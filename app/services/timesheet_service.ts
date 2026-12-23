import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Engagement from '#models/engagement'
import Timesheet from '#models/timesheet'
import TimesheetDay from '#models/timesheet_day'
import type User from '#models/user'
import TimesheetDecisionNotification from '#mails/timesheet_decision_notification'
import TimesheetsWaitingNotification from '#mails/timesheets_waiting_notification'
import { formatCalendarDate } from '#domain/availability'
import {
  canEdit,
  daysOf,
  differences,
  overLimit,
  readWeek,
  submitFrom,
  sumDays,
  type TypedDay,
  type WorkedDay,
} from '#domain/engagements'
import { amountOf, formatMinutes } from '#domain/hourly_pay'
import { WorkRefused, changeEngagement, refuseOwn, todayOf } from '#services/engagement_service'
import { onlyApplicants, type Team } from '#services/team_scope'

/**
 * The weeks of an engagement. The contractor writes, submits and takes back;
 * the company approves or sends back. An approved sheet is never changed
 * again, only added to by a correction.
 */

/** Something typed into the form is wrong; keyed like its fields. */
export class WeekInvalid extends Error {
  constructor(readonly errors: Record<string, string>) {
    super('Please check the times.')
  }
}

const CHANGED = 'This week has changed since you opened it. Please look at it again.'

/* ---------------------------------------------------------------- loading */

/** The sheet of a week and its corrections, in this order. */
export function sheetsOf(engagementId: number, monday: string, trx?: TransactionClientContract) {
  return Timesheet.query(trx ? { client: trx } : undefined)
    .where('engagement_id', engagementId)
    .where('week_starts_on', monday)
    .orderBy('correction', 'asc')
    .preload('days')
    .preload('approvedBy')
}

/**
 * For the company: 404 for another one's. A sheet the contractor has taken
 * back is found too, so that a click on an old page gets an explanation; what
 * is in it must not be shown.
 */
export function findSheetForCompany(team: Team, id: unknown) {
  return Timesheet.query()
    .where('id', Number(id) || 0)
    .whereHas('engagement', (q) =>
      q
        .where('company_id', team.company.id)
        .whereHas('application', (application) => onlyApplicants(application, team))
    )
    .preload('days')
    .preload('approvedBy')
    .preload('engagement', (q) => q.preload('rates').preload('company').preload('application'))
    .firstOrFail()
}

/** What waits for a decision of this person, the oldest week first. */
export function waitingSheets(team: Team) {
  return Timesheet.query()
    .where('status', 'submitted')
    .whereHas('engagement', (q) =>
      q
        .where('company_id', team.company.id)
        .whereHas('application', (application) => onlyApplicants(application, team))
    )
    .preload('days')
    .preload('engagement', (q) => q.preload('rates').preload('application'))
    .orderBy('week_starts_on', 'asc')
    .orderBy('id', 'asc')
}

/** Approved together, by day: what counts for the week today. */
export function approvedDays(sheets: Timesheet[]) {
  return sumDays(sheets.filter(({ status }) => status === 'approved').map(({ days }) => days))
}

/**
 * What a sheet is worth. Fixed for an approved one; before that by the rates
 * as they are now. For a correction it is the new worth of the whole week less
 * what was approved, so that all sheets of a week add up to the cent.
 */
export function amountFor(engagement: Engagement, sheet: Timesheet, sheets: Timesheet[]) {
  if (sheet.amount !== null) return sheet.amount
  const settled = sheets.filter((other) => other.id !== sheet.id && other.status === 'approved')
  const paid = settled.reduce((sum, other) => sum + other.amount!, 0)
  const all = sumDays([...settled.map(({ days }) => days), sheet.days])
  return (
    amountOf([...all].map(([day, minutes]) => ({ minutes, rate: engagement.rateOn(day) }))) - paid
  )
}

/** Minutes above the limit that this sheet adds or brings to light. Zero for one that takes time away. */
export function overLimitFor(engagement: Engagement, sheet: Timesheet, sheets: Timesheet[]) {
  if (sheet.isCorrection && sheet.minutes <= 0) return 0
  const settled = sheets.filter(
    (other) => other.correction < sheet.correction && other.status === 'approved'
  )
  const limit =
    sheet.weeklyLimitMinutes ?? settled[0]?.weeklyLimitMinutes ?? engagement.weeklyLimitMinutes
  const before = settled.reduce((sum, other) => sum + other.minutes, 0)
  return overLimit(before + sheet.minutes, limit)
}

/* ------------------------------------------------- what the contractor does */

/** Runs `work` on a week of one's own, with everything about it locked. */
function changeWeek<Result>(
  engagementId: number,
  contractor: User,
  monday: string,
  work: (
    engagement: Engagement,
    sheets: Timesheet[],
    trx: TransactionClientContract
  ) => Promise<Result>
) {
  return changeEngagement(engagementId, async (engagement, trx) => {
    if (engagement.contractorId !== contractor.id) throw new WorkRefused('This is not yours.')
    if (!daysOf(engagement, monday).length) {
      throw new WorkRefused('This week is not part of the engagement.')
    }
    if (monday > todayOf(engagement)) throw new WorkRefused('This week has not begun yet.')
    return work(engagement, await sheetsOf(engagement.id, monday, trx), trx)
  })
}

async function replaceDays(sheet: Timesheet, days: WorkedDay[], trx: TransactionClientContract) {
  await TimesheetDay.query({ client: trx }).where('timesheet_id', sheet.id).delete()
  await TimesheetDay.createMany(
    days.map((day) => ({ ...day, timesheetId: sheet.id })),
    { client: trx }
  )
  sheet.minutes = days.reduce((sum, { minutes }) => sum + minutes, 0)
}

function read(engagement: Engagement, monday: string, typed: TypedDay[]) {
  const { days, errors } = readWeek(typed, {
    dates: engagement.dates,
    monday,
    today: todayOf(engagement),
  })
  if (Object.keys(errors).length) throw new WeekInvalid(errors)
  return days
}

function submit(engagement: Engagement, sheet: Timesheet) {
  const from = submitFrom(engagement.dates, sheet.weekStartsOn)!
  if (todayOf(engagement) < from) {
    throw new WorkRefused(`This week can be submitted from ${formatCalendarDate(from)} on.`)
  }
  sheet.merge({ status: 'submitted', submittedAt: DateTime.now(), announcedAt: null })
}

/** Stores the hours of a week, and hands them in when `andSubmit` is set. */
export async function saveWeek(
  engagementId: number,
  contractor: User,
  monday: string,
  typed: TypedDay[],
  andSubmit: boolean
) {
  return changeWeek(engagementId, contractor, monday, async (engagement, [found], trx) => {
    if (found && !canEdit(found.status)) throw new WorkRefused(refusal(found))
    const days = read(engagement, monday, typed)
    if (andSubmit && !days.length) {
      throw new WorkRefused('There is no time in this week. A week without work is not submitted.')
    }
    const sheet =
      found ??
      (await Timesheet.create(
        { engagementId, weekStartsOn: monday, correction: 0, status: 'draft', version: 0 },
        { client: trx }
      ))
    await replaceDays(sheet, days, trx)
    sheet.version += 1
    if (andSubmit) submit(engagement, sheet)
    await sheet.save()
    return sheet
  })
}

function refusal(sheet: Timesheet) {
  return sheet.status === 'approved'
    ? 'This week is approved and cannot be changed any more. Write a correction instead.'
    : 'This week is submitted. Take it back first if you want to change it.'
}

/** While nobody has decided, submitted hours can be had back. */
export async function takeBack(engagementId: number, contractor: User, monday: string) {
  await changeWeek(engagementId, contractor, monday, async (_, sheets) => {
    const sheet = sheets.find(({ status }) => status === 'submitted')
    if (!sheet) throw new WorkRefused('This week does not wait for approval any more.')
    sheet.version += 1
    await sheet.merge({ status: 'draft', submittedAt: null }).save()
  })
}

/**
 * Stores how an approved week should have been, as the difference to what is
 * approved, and hands that in when `andSubmit` is set.
 */
export async function saveCorrection(
  engagementId: number,
  contractor: User,
  monday: string,
  typed: Array<Pick<TypedDay, 'day' | 'time'>>,
  reason: string,
  andSubmit: boolean
) {
  return changeWeek(engagementId, contractor, monday, async (engagement, sheets, trx) => {
    if (sheets[0]?.status !== 'approved') {
      throw new WorkRefused('This week is not approved, so it can still be changed as it is.')
    }
    const found = sheets.find(({ status }) => status !== 'approved')
    if (found && !canEdit(found.status)) throw new WorkRefused(refusal(found))
    const wanted = read(
      engagement,
      monday,
      typed.map((day) => ({ ...day, note: '' }))
    )
    const days = differences(approvedDays(sheets), wanted)
    if (andSubmit && !days.length) {
      throw new WorkRefused('This is what was approved already, so there is nothing to correct.')
    }
    const sheet = found ?? (await addCorrection(engagementId, sheets, { status: 'draft' }, trx))
    await replaceDays(sheet, days, trx)
    sheet.merge({ version: sheet.version + 1, correctionReason: reason })
    if (andSubmit) submit(engagement, sheet)
    await sheet.save()
    return sheet
  })
}

function addCorrection(
  engagementId: number,
  sheets: Timesheet[],
  values: Pick<Timesheet, 'status'> & Partial<Timesheet>,
  trx: TransactionClientContract
) {
  const last = sheets.at(-1)!
  return Timesheet.create(
    {
      engagementId,
      weekStartsOn: last.weekStartsOn,
      correction: last.correction + 1,
      version: 1,
      minutes: 0,
      ...values,
    },
    { client: trx }
  )
}

/** Gives up a correction that is still with the contractor. The approved hours stay. */
export async function discardCorrection(engagementId: number, contractor: User, monday: string) {
  await changeWeek(engagementId, contractor, monday, async (_, sheets) => {
    const sheet = sheets.find((row) => row.isCorrection && canEdit(row.status))
    if (!sheet) throw new WorkRefused('There is no correction to discard.')
    await sheet.delete()
  })
}

/* ----------------------------------------------------- what the company does */

/**
 * Locks the sheet for a decision about what the page showed. `version` is
 * the one of that page.
 */
function decide<Result>(
  sheet: Timesheet,
  actor: User,
  version: number,
  work: (
    engagement: Engagement,
    sheet: Timesheet,
    sheets: Timesheet[],
    trx: TransactionClientContract
  ) => Promise<Result>
) {
  return changeEngagement(sheet.engagementId, async (engagement, trx) => {
    refuseOwn(engagement, actor)
    const sheets = await sheetsOf(engagement.id, sheet.weekStartsOn, trx)
    const now = sheets.find(({ id }) => id === sheet.id)
    if (now?.status === 'approved') throw new WorkRefused('This week is approved already.')
    if (!now || now.status !== 'submitted' || now.version !== version) {
      throw new WorkRefused(CHANGED)
    }
    return work(engagement, now, sheets, trx)
  })
}

/**
 * Approves the hours as they were on the page, copies the rates into them and
 * locks them. Time above the limit needs a word of its own.
 */
export async function approveSheet(
  sheet: Timesheet,
  actor: User,
  seen: { version: number; acceptOverLimit: boolean }
) {
  return decide(sheet, actor, seen.version, async (engagement, row, sheets, trx) => {
    const over = overLimitFor(engagement, row, sheets)
    if (over && !seen.acceptOverLimit) {
      throw new WorkRefused(
        `This is ${formatMinutes(over)} hours above the weekly limit. Tick that you approve them too, or send the week back.`,
        'acceptOverLimit'
      )
    }
    const amount = amountFor(engagement, row, sheets)
    for (const day of row.days) await day.merge({ rate: engagement.rateOn(day.day) }).save()
    const limit = sheets.find((other) => other.status === 'approved')?.weeklyLimitMinutes
    await row
      .merge({
        status: 'approved',
        amount,
        weeklyLimitMinutes: limit ?? engagement.weeklyLimitMinutes,
        approvedAt: DateTime.now(),
        approvedById: actor.id,
        returnReason: null,
      })
      .save()
    await tellDecision(row.id, trx)
    return row
  })
}

export async function sendBack(
  sheet: Timesheet,
  actor: User,
  seen: { version: number; reason: string }
) {
  await decide(sheet, actor, seen.version, async (_engagement, row, _sheets, trx) => {
    await row
      .merge({
        status: 'returned',
        returnReason: seen.reason,
        submittedAt: null,
        version: row.version + 1,
      })
      .save()
    await tellDecision(row.id, trx)
  })
}

/**
 * The company found something wrong in a week it has approved. That opens a
 * correction for the contractor to fill in; the approved hours stay as they
 * are until one is approved.
 */
export async function askForCorrection(sheet: Timesheet, actor: User, reason: string) {
  await changeEngagement(sheet.engagementId, async (engagement, trx) => {
    refuseOwn(engagement, actor)
    if (engagement.contractorId === null) {
      throw new WorkRefused('The contractor has deleted their account.')
    }
    const sheets = await sheetsOf(engagement.id, sheet.weekStartsOn, trx)
    if (sheets[0]?.status !== 'approved') throw new WorkRefused('This week is not approved yet.')
    if (sheets.some(({ status }) => status !== 'approved')) {
      throw new WorkRefused('There is a correction of this week already that is not decided.')
    }
    const row = await addCorrection(
      engagement.id,
      sheets,
      { status: 'returned', returnReason: reason },
      trx
    )
    await tellDecision(row.id, trx)
  })
}

async function tellDecision(id: number, trx: TransactionClientContract) {
  const message = await TimesheetDecisionNotification.about(id, trx)
  if (message) await mail.sendLater(message, { client: trx })
}

/* ---------------------------------------------------------- by the clock */

const COLLECT_MINUTES = 60

/**
 * Tells teams that weeks wait. On a Friday afternoon many come in at once, so
 * the first of them waits an hour for the others, and all go into one email.
 */
export async function announceWaitingWeeks(now = DateTime.now()) {
  const due = await db
    .from('timesheets as t')
    .join('engagements as e', 'e.id', 't.engagement_id')
    .where('t.status', 'submitted')
    .whereNull('t.announced_at')
    .groupBy('e.company_id')
    .havingRaw('min(t.submitted_at) <= ?', [now.minus({ minutes: COLLECT_MINUTES }).toJSDate()])
    .orderBy('e.company_id')
    .select('e.company_id')
  let sent = 0
  for (const { company_id: companyId } of due) {
    const telling = db.transaction(async (trx) => {
      const claimed = await trx
        .from('timesheets')
        .where('status', 'submitted')
        .whereNull('announced_at')
        .whereIn(
          'engagement_id',
          trx.from('engagements').where('company_id', companyId).select('id')
        )
        .update({ announced_at: now.toJSDate() }, ['id'])
      // Another scheduler was faster.
      if (!claimed.length) return 0
      // None when nobody is left in the company.
      const messages = await TimesheetsWaitingNotification.forTeam(companyId, trx)
      for (const message of messages) await mail.sendLater(message, { client: trx })
      return messages.length
    })
    sent += await telling.catch((error) => {
      logger.error({ err: error, companyId }, 'could not tell a company about hours')
      return 0
    })
  }
  return sent
}
