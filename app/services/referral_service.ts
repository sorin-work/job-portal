import { randomBytes } from 'node:crypto'
import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Application from '#models/application'
import type { ApplicationStatus } from '#models/application'
import Job from '#models/job'
import Referral from '#models/referral'
import ReferralLink from '#models/referral_link'
import ReferralOffer from '#models/referral_offer'
import type User from '#models/user'
import ReferralConfirmNotification from '#mails/referral_confirm_notification'
import {
  LINKS_PER_ACCOUNT,
  afterMove,
  answerProblem,
  looksLikeOnePerson,
  type ReferralProblem,
  type StayAnswer,
} from '#domain/referrals'
import { mailAddressesOf, peopleOf } from '#services/company_people'
import { rememberReferral, rememberedCode } from '#services/referral_cookie'

/**
 * Who sent whom, and what became of the reward. Nothing here is read by the
 * match score, a list of applicants or a prompt, and that must stay so: a
 * company pays for a referral, and it says nothing about the person.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class ReferralRefused extends Error {}

/* --------------------------------------------------------------- the links */

/** The reward of an advert that anyone can see and apply to, or null. */
export async function openOffer(jobId: number, trx?: TransactionClientContract) {
  const job = await Job.query({ client: trx })
    .withScopes((scopes) => scopes.listed())
    .where('jobs.id', jobId)
    .first()
  return job && ReferralOffer.query({ client: trx }).where('job_id', jobId).first()
}

/** Nobody is paid for bringing people to their own company, admins neither. */
export async function isOnTheTeam(
  userId: number,
  companyId: number,
  trx?: TransactionClientContract
) {
  const team = await peopleOf(companyId, trx)
  return team.some((person) => person.id === userId)
}

export function linkOf(userId: number, jobId: number) {
  return ReferralLink.query().where({ user_id: userId, job_id: jobId }).first()
}

/** Somebody's personal link to an advert: the one they have, or a new one. */
export async function createLink(user: User, job: Job) {
  if (!(await openOffer(job.id))) {
    throw new ReferralRefused('There is no reward for this advert at the moment.')
  }
  if (await isOnTheTeam(user.id, job.companyId)) {
    throw new ReferralRefused('You work for this company, so there is no reward for you here.')
  }
  return db.transaction(async (trx) => {
    // One after the other, or two clicks could get past the limit together.
    await trx.from('users').where('id', user.id).forUpdate().select('id')
    const mine = () => ReferralLink.query({ client: trx }).where('user_id', user.id)
    const existing = await mine().where('job_id', job.id).first()
    if (existing) return existing

    const open = await mine().whereHas('job', (q) => q.withScopes((scopes) => scopes.listed()))
    if (open.length >= LINKS_PER_ACCOUNT) {
      throw new ReferralRefused(
        `You have links to ${LINKS_PER_ACCOUNT} open adverts, which is the limit. You can make another one when one of the adverts has ended.`
      )
    }
    return ReferralLink.create(
      { code: randomBytes(12).toString('hex'), jobId: job.id, userId: user.id },
      { client: trx }
    )
  })
}

async function findLink(code: string, jobId: number, trx?: TransactionClientContract) {
  const link = await ReferralLink.query({ client: trx })
    .where({ code, job_id: jobId })
    .preload('user')
    .first()
  // The account can go between the two queries.
  return link?.user ? link : null
}

/**
 * Somebody opened a link. The first one to an advert is remembered in their
 * browser and nothing is written down here, so nobody can be told about it
 * either. A link that is not good for anything just leads to the advert.
 */
export async function openLink(ctx: HttpContext, jobId: number, code: string) {
  const link = await findLink(code, jobId)
  if (!link || !(await openOffer(jobId))) return 'nothing'

  const viewer = ctx.auth.user
  if (viewer?.id === link.userId) return 'own'
  if (viewer && (!viewer.isCandidate || (await hasApplied(viewer.id, jobId)))) return 'nothing'

  const first = await arrivedThrough(ctx, jobId)
  if (!first || first.userId === viewer?.id) rememberReferral(ctx, jobId, code)
  return 'remembered'
}

/** The link this browser opened first, unless its owner is gone. */
export async function arrivedThrough(ctx: HttpContext, jobId: number) {
  const code = rememberedCode(ctx, jobId)
  return code ? findLink(code, jobId) : null
}

export async function hasApplied(userId: number, jobId: number) {
  return !!(await db.from('applications').where({ candidate_id: userId, job_id: jobId }).first())
}

/* -------------------------------------------------------------- the credit */

/**
 * Why nobody gets credit for this applicant, or null. Asked for the form and
 * again when it is sent. The answer is for the applicant only: to the company
 * it would say that somebody it wrote to in the talent pool is this person.
 */
export async function referralProblem(
  link: ReferralLink,
  applicant: User,
  job: { id: number; companyId: number },
  applicationId: number | null = null,
  trx?: TransactionClientContract
): Promise<ReferralProblem | null> {
  if (link.userId === applicant.id) return 'own'
  if (await isOnTheTeam(link.userId, job.companyId, trx)) return 'unusable'

  const client = trx ?? db
  const phones = await client
    .from('candidate_profiles')
    .whereIn('user_id', [link.userId, applicant.id])
    .select('user_id', 'phone')
  const account = (user: User) => ({
    email: user.email,
    phone: phones.find((row) => row.user_id === user.id)?.phone ?? null,
  })
  if (looksLikeOnePerson(account(link.user), account(applicant))) return 'own'

  const applied = await client
    .from('applications')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .where('jobs.company_id', job.companyId)
    .where('applications.candidate_id', applicant.id)
    .whereNot('applications.id', applicationId ?? 0)
    .first()
  const asked = await client
    .from('contact_requests')
    .where({ candidate_id: applicant.id, company_id: job.companyId })
    .first()
  return applied || asked ? 'known' : null
}

/**
 * Notes who sent this applicant, together with the application. Only when
 * the form said so: whoever loaded it before opening the link was told
 * nothing about it. Never a reason for an application to fail.
 */
export async function creditReferral(
  ctx: HttpContext,
  application: Application,
  job: Job,
  trx: TransactionClientContract
) {
  if (!['1', 'true', true].includes(ctx.request.input('referral'))) return
  const applicant = ctx.auth.getUserOrFail()
  const code = rememberedCode(ctx, job.id)
  if (!code) return

  // Two adverts of one company at the same moment: the second is known.
  await trx.rawQuery('SELECT id FROM users WHERE id = ? FOR NO KEY UPDATE', [applicant.id])
  // The owner's account cannot be deleted from here on. If that is under way,
  // this waits for it and finds nobody.
  const owner = await trx.rawQuery(
    `SELECT users.id FROM users JOIN referral_links ON referral_links.user_id = users.id
     WHERE referral_links.code = ? AND referral_links.job_id = ? FOR KEY SHARE OF users`,
    [code, job.id]
  )
  if (!owner.rows.length) return
  const link = await findLink(code, job.id, trx)
  const offer = await ReferralOffer.query({ client: trx }).where('job_id', job.id).first()
  if (!link || !offer) return
  if (await referralProblem(link, applicant, job, application.id, trx)) return

  await Referral.create(
    {
      linkId: link.id,
      applicationId: application.id,
      amount: offer.amount,
      currency: offer.currency,
      stayDays: offer.stayDays,
      status: 'applied',
    },
    { client: trx }
  )
}

/* -------------------------------------------------------------- the reward */

/** Part of every move of an application, in its transaction. */
export async function referralAfterMove(
  applicationId: number,
  from: ApplicationStatus,
  to: ApplicationStatus,
  trx: TransactionClientContract
) {
  if (from !== 'hired' && to !== 'hired') return
  // Without an account there is nobody to get a reward.
  const referral = await Referral.query({ client: trx })
    .where('application_id', applicationId)
    .whereNotNull('link_id')
    .forUpdate()
    .first()
  const status = referral && afterMove(referral.status, from, to)
  if (!status) return

  const hiredAt = status === 'waiting' ? DateTime.now() : null
  await referral
    .merge({
      status,
      hiredAt,
      confirmFrom: hiredAt?.plus({ days: referral.stayDays }) ?? null,
      askedAt: null,
      answeredAt: null,
      answeredById: null,
    })
    .save()
}

/** The rewards of a company: referrals of people it hired. */
export function rewardsOf(companyId: number, trx?: TransactionClientContract) {
  return Referral.query({ client: trx })
    .whereNot('status', 'applied')
    .whereHas('application', (q) =>
      q.whereHas('job', (job) => job.where('jobs.company_id', companyId))
    )
}

export async function answerStay(companyId: number, id: number, answer: StayAnswer, actor: User) {
  return changeReward(companyId, id, (referral) => {
    const problem = answerProblem(
      { status: referral.status, confirmFrom: referral.confirmFrom?.toJSDate() ?? null },
      answer,
      new Date()
    )
    if (problem) throw new ReferralRefused(problem)
    const status = answer === 'stayed' ? 'due' : 'not_due'
    if (referral.status === status) return false
    referral.merge({ status, answeredAt: DateTime.now(), answeredById: actor.id })
    return true
  })
}

export async function markPaid(companyId: number, id: number, actor: User) {
  return changeReward(companyId, id, (referral) => {
    if (referral.status === 'paid') return false
    if (referral.status !== 'due') throw new ReferralRefused('This reward is not due.')
    referral.merge({ status: 'paid', paidAt: DateTime.now(), paidById: actor.id })
    return true
  })
}

/** 404 for a reward of another company. Says whether anything changed. */
async function changeReward(
  companyId: number,
  id: number,
  change: (referral: Referral) => boolean
): Promise<{ referral: Referral; changed: boolean }> {
  return db.transaction(async (trx) => {
    const referral = await rewardsOf(companyId, trx)
      .where('referrals.id', id)
      .forUpdate()
      .firstOrFail()
    if (referral.linkId === null) {
      throw new ReferralRefused('The person who referred has deleted their account.')
    }
    const changed = change(referral)
    if (changed) await referral.save()
    return { referral, changed }
  })
}

/**
 * The time is over: the team is asked by email if the person is still there.
 * Once per hire; after that it waits on the list. A suspended company is
 * asked when it is back.
 */
export async function askAboutRewards(now = DateTime.now()) {
  const waiting = await db
    .from('referrals')
    .join('applications', 'applications.id', 'referrals.application_id')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .join('companies', 'companies.id', 'jobs.company_id')
    .where('referrals.status', 'waiting')
    .whereNull('referrals.asked_at')
    .where('referrals.confirm_from', '<=', now.toJSDate())
    .whereNull('companies.suspended_at')
    .orderBy('referrals.id')
    .select(
      'referrals.id',
      'referrals.stay_days as stayDays',
      'jobs.title',
      'jobs.id as jobId',
      'jobs.company_id as companyId'
    )

  let asked = 0
  for (const row of waiting) {
    const about = { jobId: row.jobId }
    const team = await mailAddressesOf(row.companyId, 'applications', about, {
      needs: 'rewards.manage',
    })
    const asking = db.transaction(async (trx) => {
      const claimed = await trx
        .from('referrals')
        .where('id', row.id)
        .where('status', 'waiting')
        .whereNull('asked_at')
        .update({ asked_at: now.toJSDate() }, ['id'])
      // Another scheduler was faster, or somebody has just answered.
      if (!claimed.length || !team.length) return
      await mail.sendLater(
        new ReferralConfirmNotification(team, {
          referralId: row.id,
          job: row.title,
          stayDays: row.stayDays,
        }),
        { client: trx }
      )
      asked += 1
    })
    await asking.catch((error) =>
      logger.error({ err: error, referral: row.id }, 'could not ask about a reward')
    )
  }
  return asked
}

/* ------------------------------------------------------ a deleted account */

/**
 * Part of deleting an account, before the applications are made anonymous.
 *
 * Of somebody who applied: the referral stops pointing to the application and
 * is only a number for the one who sent the link. If they were hired, it
 * keeps pointing there, because the company still owes somebody a reward.
 *
 * Of somebody who referred: the links go with the account, and so does every
 * referral without a hire. Rewards that are open end, since there is nobody
 * left to pay. The company keeps those and the paid ones, without a name.
 */
export async function forgetReferralsOf(user: User, trx: TransactionClientContract) {
  await trx.from('users').where('id', user.id).forUpdate().select('id')
  // Locked before the referrals, as a move of the application does it.
  const applications = await trx
    .from('applications')
    .where('candidate_id', user.id)
    .orderBy('id')
    .forUpdate()
    .select('id')
  const now = new Date()
  await trx
    .from('referrals')
    .whereIn(
      'application_id',
      applications.map((row) => row.id)
    )
    .where('status', 'applied')
    .update({ application_id: null, updated_at: now })

  const links = await trx.from('referral_links').where('user_id', user.id).select('id')
  const sent = () =>
    trx.from('referrals').whereIn(
      'link_id',
      links.map((row) => row.id)
    )
  await sent().where('status', 'applied').delete()
  await sent()
    .whereIn('status', ['waiting', 'due'])
    .update({ status: 'not_due', answered_at: now, answered_by_id: null, updated_at: now })
}
