import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CandidatePreference from '#models/candidate_preference'
import Engagement from '#models/engagement'
import EngagementRate from '#models/engagement_rate'
import Timesheet from '#models/timesheet'
import type User from '#models/user'
import EngagementUpdateNotification from '#mails/engagement_update_notification'
import TimesheetReminderNotification from '#mails/timesheet_reminder_notification'
import {
  START_BACK_DAYS,
  changeRate,
  endProblem,
  overlaps,
  rateChangeProblem,
  weekToRemindOf,
  type EngagementDates,
} from '#domain/engagements'
import { formatRate } from '#domain/hourly_pay'
import { addDays, localTime, sundayOf } from '#domain/weeks'
import { acceptedOfferOf } from '#services/offer_service'
import { onlyApplicants, type Team } from '#services/team_scope'

/**
 * People who work for a company after the hire: their rate, limit and dates.
 * The weeks are in timesheet_service.ts.
 *
 * Every change of an engagement or of its weeks holds the locks on the
 * application and on the engagement, in this order, so a rate never changes in
 * the middle of an approval and two engagements never grow into each other.
 */

/** Something that cannot be done now, in words for whoever tried; `field` is one of the form. */
export class WorkRefused extends Error {
  constructor(
    message: string,
    readonly field: string | null = null
  ) {
    super(message)
  }
}

const OWN =
  'This is your own engagement. Somebody else in the company has to decide about your rate, dates and hours.'

/* ---------------------------------------------------------------- loading */

function complete(trx?: TransactionClientContract) {
  return Engagement.query(trx ? { client: trx } : undefined)
    .preload('rates')
    .preload('company')
    .preload('application', (q) => q.preload('job'))
}

/** 404 for those of another company, and of an applicant they do not reach. */
export function findForCompany(team: Team, id: unknown) {
  return complete()
    .where('company_id', team.company.id)
    .whereHas('application', (q) => onlyApplicants(q, team))
    .where('id', Number(id) || 0)
    .firstOrFail()
}

/** 404 for those of somebody else. */
export function findForContractor(userId: number, id: unknown) {
  return complete()
    .where('contractor_id', userId)
    .where('id', Number(id) || 0)
    .firstOrFail()
}

/** Which day it is for the contractor. */
export function todayOf(engagement: Engagement, now = new Date()) {
  return localTime(engagement.timeZone, now).day
}

/* --------------------------------------------------------------- changing */

/** Runs `work` with the engagement locked and with its rates, as it is now. */
export async function changeEngagement<Result>(
  id: number,
  work: (engagement: Engagement, trx: TransactionClientContract) => Promise<Result>
): Promise<Result> {
  return db.transaction(async (trx) => {
    await trx
      .from('applications')
      .whereIn('id', trx.from('engagements').where('id', id).select('application_id'))
      .forUpdate()
      .select('id')
    const engagement = await complete(trx).where('id', id).forUpdate().first()
    if (!engagement) throw new WorkRefused('This engagement is not here any more.')
    return work(engagement, trx)
  })
}

/** For everything the company does: the contractor may be one of its admins. */
export function refuseOwn(engagement: Engagement, actor: User) {
  if (engagement.contractorId === actor.id) throw new WorkRefused(OWN)
}

function refuseGone(engagement: Engagement) {
  if (engagement.contractorId === null) {
    throw new WorkRefused('The contractor has deleted their account.')
  }
}

/** Weeks that wait for approval look different now, so nobody approves the old view. */
async function touchOpenWeeks(engagement: Engagement, trx: TransactionClientContract) {
  await trx
    .from('timesheets')
    .where('engagement_id', engagement.id)
    .whereNot('status', 'approved')
    .increment('version', 1)
}

export type EngagementTerms = EngagementDates & {
  title: string
  currency: string
  rate: number
  weeklyLimitMinutes: number
}

/**
 * Starts an engagement with somebody who was hired. With an accepted offer
 * for work by the hour the contractor gets at least what they said yes to.
 */
export async function startEngagement(
  application: Application,
  actor: User,
  terms: EngagementTerms
) {
  const zone = await timeZoneOf(application)
  const today = localTime(zone).day
  if (terms.startsOn < addDays(today, -START_BACK_DAYS)) {
    throw new WorkRefused('The start is more than a year ago.', 'startsOn')
  }
  if (terms.endsOn !== null && terms.endsOn < terms.startsOn) {
    throw new WorkRefused('The end is before the start.', 'endsOn')
  }
  return db.transaction(async (trx) => {
    // In the order in which deleting an account locks them.
    if (application.candidateId) {
      await trx.from('users').where('id', application.candidateId).forShare().select('id')
    }
    const row = await Application.query({ client: trx })
      .where('id', application.id)
      .forUpdate()
      .preload('job', (q) => q.preload('company'))
      .firstOrFail()
    if (row.status !== 'hired' || row.candidateId === null) {
      throw new WorkRefused('Only somebody who was hired can start to work.')
    }
    if (row.candidateId === actor.id) throw new WorkRefused(OWN)
    if (row.job.company.isSuspended) {
      throw new WorkRefused('The company is suspended, so no new engagement can start.')
    }
    const others = await Engagement.query({ client: trx }).where('application_id', row.id)
    if (others.some((other) => overlaps(other, terms))) {
      throw new WorkRefused('There is an engagement for these days already.', 'startsOn')
    }

    const offer = await acceptedOfferOf(row.id, trx)
    const first = offer !== null && !others.some((other) => other.offerId === offer.id)
    if (first && offer.kind === 'contractor' && offer.payPeriod === 'hour') {
      if (terms.currency !== offer.payCurrency || terms.rate < offer.payCents) {
        throw new WorkRefused(
          `The accepted offer says ${formatRate(offer.payCents, offer.payCurrency)}. It can be more, but not less.`,
          'rate'
        )
      }
    }

    const { rate, ...rest } = terms
    const engagement = await Engagement.create(
      {
        ...rest,
        companyId: row.job.companyId,
        applicationId: row.id,
        contractorId: row.candidateId,
        offerId: offer?.id ?? null,
        timeZone: zone,
        createdById: actor.id,
      },
      { client: trx }
    )
    await EngagementRate.create(
      { engagementId: engagement.id, startsOn: terms.startsOn, rate, createdById: actor.id },
      { client: trx }
    )
    await tell(engagement.id, 'started', trx)
    return engagement
  })
}

/** The company never sees it, so it need not have been shared. */
async function timeZoneOf(application: Application) {
  const own = application.candidateId
    ? await CandidatePreference.find(application.candidateId)
    : null
  return own?.timeZone ?? application.preferences?.timeZone ?? 'UTC'
}

/** The Sunday of the latest approved week: until then the money is settled. */
export async function approvedUntil(engagement: Engagement, trx?: TransactionClientContract) {
  const last = await Timesheet.query(trx ? { client: trx } : undefined)
    .withScopes((scopes) => scopes.approved())
    .where('engagement_id', engagement.id)
    .orderBy('week_starts_on', 'desc')
    .first()
  return last ? sundayOf(last.weekStartsOn) : null
}

/** Another rate from a day on. What was planned from that day on is dropped. */
export async function setRate(id: number, actor: User, change: { startsOn: string; rate: number }) {
  return changeEngagement(id, async (engagement, trx) => {
    refuseOwn(engagement, actor)
    refuseGone(engagement)
    const before = engagement.ratesFrom
    const wanted = { from: change.startsOn, rate: change.rate }
    const problem = rateChangeProblem({
      dates: engagement.dates,
      rates: before,
      change: wanted,
      today: todayOf(engagement),
      approvedUntil: await approvedUntil(engagement, trx),
    })
    if (problem) throw new WorkRefused(problem, 'startsOn')

    const kept = new Set(changeRate(before, wanted).map(({ from }) => from))
    kept.delete(wanted.from)
    await EngagementRate.query({ client: trx })
      .where('engagement_id', id)
      .whereNotIn('starts_on', [...kept])
      .delete()
    await EngagementRate.create(
      { engagementId: id, startsOn: change.startsOn, rate: change.rate, createdById: actor.id },
      { client: trx }
    )
    await touchOpenWeeks(engagement, trx)
    await tell(id, 'changed', trx)
  })
}

/** Title, limit and end. Answers whether anything was different. */
export async function updateEngagement(
  id: number,
  actor: User,
  terms: { title: string; weeklyLimitMinutes: number; endsOn: string | null }
) {
  return changeEngagement(id, async (engagement, trx) => {
    refuseOwn(engagement, actor)
    refuseGone(engagement)
    const { endsOn } = terms
    const before = engagement.endsOn
    if (endsOn !== before) {
      const longer = before !== null && (endsOn === null || endsOn > before)
      if (longer && engagement.company.isSuspended) {
        throw new WorkRefused(
          'The company is suspended, so the engagement cannot go on for longer.',
          'endsOn'
        )
      }
      if (endsOn !== null) {
        const problem = endProblem({
          startsOn: engagement.startsOn,
          endsOn,
          today: todayOf(engagement),
          lastWorked: await lastWorkedDay(id, trx),
        })
        if (problem) throw new WorkRefused(problem, 'endsOn')
      }
      const others = await Engagement.query({ client: trx })
        .where('application_id', engagement.applicationId)
        .whereNot('id', id)
      if (longer && others.some((o) => overlaps(o, { startsOn: engagement.startsOn, endsOn }))) {
        throw new WorkRefused('There is another engagement for these days.', 'endsOn')
      }
    }
    engagement.merge(terms)
    if (!engagement.$isDirty) return false
    if (engagement.$dirty.weeklyLimitMinutes !== undefined) await touchOpenWeeks(engagement, trx)
    await engagement.save()
    // Changes planned for days that are not part of it any more.
    if (endsOn !== null) {
      await EngagementRate.query({ client: trx })
        .where('engagement_id', id)
        .where('starts_on', '>', endsOn)
        .delete()
    }
    await tell(id, 'changed', trx)
    return true
  })
}

async function lastWorkedDay(id: number, trx: TransactionClientContract): Promise<string | null> {
  const row = await trx
    .from('timesheet_days as d')
    .join('timesheets as t', 't.id', 'd.timesheet_id')
    .where('t.engagement_id', id)
    .select(trx.raw("to_char(max(d.day), 'YYYY-MM-DD') as day"))
    .first()
  return row?.day ?? null
}

/** For one that was a mistake. As soon as there is time in it, it can only be ended. */
export async function removeEngagement(id: number, actor: User) {
  await changeEngagement(id, async (engagement, trx) => {
    refuseOwn(engagement, actor)
    if (await lastWorkedDay(id, trx)) {
      throw new WorkRefused('There is time entered already. End the engagement instead.')
    }
    // Before the row goes: the mail is about the application then.
    if (engagement.contractorId !== null) {
      await mail.sendLater(await EngagementUpdateNotification.about(engagement, 'removed', trx), {
        client: trx,
      })
    }
    await engagement.useTransaction(trx).delete()
  })
}

async function tell(id: number, what: 'started' | 'changed', trx: TransactionClientContract) {
  const engagement = await complete(trx).where('id', id).firstOrFail()
  const message = await EngagementUpdateNotification.about(engagement, what, trx)
  await mail.sendLater(message, { client: trx })
}

/** Where the contractor is; only they can say so. */
export async function setTimeZone(id: number, contractor: User, timeZone: string) {
  await changeEngagement(id, async (engagement) => {
    if (engagement.contractorId !== contractor.id) throw new WorkRefused('This is not yours.')
    await engagement.merge({ timeZone }).save()
  })
}

/* ---------------------------------------------------------- by the clock */

/**
 * Reminds contractors on Monday morning of last week, once, if they have
 * not handed it in. Those who got it back had an email about that.
 */
export async function remindOfWeeks(now = new Date()) {
  const today = DateTime.fromJSDate(now, { zone: 'utc' })
  // Every zone is within a day of UTC; weekToRemindOf looks closer.
  const candidates = await Engagement.query()
    .whereNotNull('contractor_id')
    .where('starts_on', '<=', today.plus({ days: 1 }).toISODate()!)
    .where((q) =>
      q.whereNull('ends_on').orWhere('ends_on', '>=', today.minus({ days: 10 }).toISODate()!)
    )
    .orderBy('id')
  let sent = 0
  for (const engagement of candidates) {
    const week = weekToRemindOf(engagement, now)
    if (week && !wasRemindedOf(engagement, week) && (await remindOf(engagement.id, week, now))) {
      sent += 1
    }
  }
  return sent
}

function wasRemindedOf({ remindedFor }: Engagement, week: string) {
  return remindedFor !== null && remindedFor >= week
}

function remindOf(id: number, week: string, now: Date) {
  return changeEngagement(id, async (engagement, trx) => {
    // Another scheduler was faster, or the account is on its way out.
    if (engagement.contractorId === null || wasRemindedOf(engagement, week)) return false
    if (weekToRemindOf(engagement, now) !== week) return false
    await engagement.merge({ remindedFor: week }).save()
    const message = await TimesheetReminderNotification.forWeek(id, week, trx)
    if (!message) return false
    await mail.sendLater(message, { client: trx })
    return true
  }).catch((error) => {
    // Removed since the list was made.
    if (!(error instanceof WorkRefused)) {
      logger.error({ err: error, engagement: id }, 'could not remind of a week')
    }
    return false
  })
}

/* ------------------------------------------------------ deleted accounts */

/**
 * Part of deleting an account. What the company has approved stays, because
 * its books are made of it: days, minutes, rates, sums, title and dates,
 * without a name. What the person wrote goes, and so does every week that is
 * not approved. An engagement without an approved week goes as a whole.
 */
export async function forgetContractor(userId: number, trx: TransactionClientContract) {
  const engagements = await Engagement.query({ client: trx })
    .where('contractor_id', userId)
    .orderBy('id')
    .forUpdate()
  if (!engagements.length) return
  const ids = engagements.map(({ id }) => id)
  await trx.from('timesheets').whereIn('engagement_id', ids).whereNot('status', 'approved').delete()
  await trx
    .from('timesheet_days')
    .whereIn('timesheet_id', trx.from('timesheets').whereIn('engagement_id', ids).select('id'))
    .update({ note: null })
  await trx.from('timesheets').whereIn('engagement_id', ids).update({ correction_reason: null })

  const kept = await trx.from('timesheets').whereIn('engagement_id', ids).distinct('engagement_id')
  const withHours = new Set(kept.map((row) => row.engagement_id as number))
  for (const engagement of engagements) {
    if (!withHours.has(engagement.id)) {
      await engagement.delete()
      continue
    }
    const today = todayOf(engagement)
    if (engagement.endsOn === null || engagement.endsOn > today) {
      engagement.endsOn = today < engagement.startsOn ? engagement.startsOn : today
    }
    // A time zone says roughly where somebody lives.
    await engagement.merge({ contractorId: null, timeZone: 'UTC' }).save()
  }
}
