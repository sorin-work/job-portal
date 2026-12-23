import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import type Application from '#models/application'
import type Job from '#models/job'
import Referral from '#models/referral'
import ReferralLink from '#models/referral_link'
import ReferralOffer from '#models/referral_offer'
import type User from '#models/user'
import { companyWithClient } from '#domain/house'
import type { RewardStatus, RewardTerms } from '#domain/referrals'
import { absoluteUrl } from '#services/links'
import {
  arrivedThrough,
  hasApplied,
  isOnTheTeam,
  linkOf,
  openOffer,
  referralProblem,
  rewardsOf,
} from '#services/referral_service'

const terms = ({ amount, currency, stayDays }: RewardTerms): RewardTerms => ({
  amount,
  currency,
  stayDays,
})

/** Goes through the advert's address, so it still leads there without a reward. */
function linkUrl(job: Job, link: ReferralLink) {
  return absoluteUrl(`${job.path}/r/${link.code}`)
}

/**
 * On the public page of an advert: the reward, the reader's own link, and that
 * they came through somebody else's. It never says whose.
 */
export async function referralOnAdvert(ctx: HttpContext, job: Job) {
  const offer = await openOffer(job.id)
  if (!offer) return null
  const user = ctx.auth.user
  if (user && (await isOnTheTeam(user.id, job.companyId))) return null

  const link = user ? await linkOf(user.id, job.id) : null
  const arrived = await arrivedThrough(ctx, job.id)
  return {
    reward: terms(offer),
    link: link ? linkUrl(job, link) : null,
    next: !user ? ('sign_in' as const) : !user.isVerified ? ('confirm' as const) : null,
    arrived:
      arrived !== null &&
      arrived.userId !== user?.id &&
      (!user || (user.isCandidate && !(await hasApplied(user.id, job.id)))),
  }
}

/** For the form: what the applicant has to know before sending it. */
export async function referralOnForm(ctx: HttpContext, job: Job) {
  const link = await arrivedThrough(ctx, job.id)
  const offer = link && (await ReferralOffer.find(job.id))
  if (!offer) return null
  const problem = await referralProblem(link, ctx.auth.getUserOrFail(), job)
  return { reward: terms(offer), problem }
}

/** On the candidate's own application: that a referral was noted. */
export async function referralForCandidate(application: Application) {
  const referral = await Referral.findBy('applicationId', application.id)
  return referral && { reward: terms(referral), hired: referral.status !== 'applied' }
}

/** On the application, for the company it went to. */
export async function referralForEmployer(application: Application) {
  const referral = await Referral.query()
    .where('application_id', application.id)
    .preload('link', (q) => q.preload('user'))
    .first()
  if (!referral) return null
  return {
    // Null when that account is deleted.
    by: referral.link?.user.fullName ?? null,
    reward: terms(referral),
    status: referral.status,
  }
}

/** What a company has to do about its rewards; null when there are none. */
export async function referralsToDo(companyId: number) {
  const open = await rewardsOf(companyId).select('status', 'link_id', 'confirm_from')
  if (!open.length) return null
  const payable = open.filter((referral) => referral.linkId !== null)
  return {
    toConfirm: payable.filter(
      ({ status, confirmFrom }) => status === 'waiting' && confirmFrom!.toMillis() <= Date.now()
    ).length,
    toPay: payable.filter(({ status }) => status === 'due').length,
  }
}

/** One line of the company's list. Needs everything `rewardsPage` loads. */
export function serializeReward(referral: Referral) {
  const { application, link } = referral
  return {
    id: referral.id,
    status: referral.status as RewardStatus,
    reward: terms(referral),
    applicant: application.candidateName,
    applicationId: application.id,
    job: { id: application.job.id, title: application.job.title },
    // They were told that the company sees both. Null when the account is gone.
    referrer: link ? { name: link.user.fullName, email: link.user.email } : null,
    hiredAt: referral.hiredAt!.toISO()!,
    confirmFrom: referral.confirmFrom!.toISO()!,
    timeIsOver: referral.confirmFrom!.toMillis() <= Date.now(),
    answeredAt: referral.answeredAt?.toISO() ?? null,
    answeredBy: referral.answeredBy?.fullName ?? null,
    paidAt: referral.paidAt?.toISO() ?? null,
    paidBy: referral.paidBy?.fullName ?? null,
  }
}

/**
 * For the one who refers. An application is private, so this has counts and
 * the state of rewards, and nothing to tell one from the other: no names, no
 * dates, no ids, and no word about anybody who was not hired.
 */
export async function referralsOfUser(user: User) {
  const links = await ReferralLink.query()
    .where('user_id', user.id)
    .preload('job', (q) => q.preload('company'))
    .preload('referrals')
    .orderBy('id', 'desc')
  const offers = await ReferralOffer.query().whereIn(
    'job_id',
    links.map((link) => link.jobId)
  )

  return links.map((link) => {
    const { job } = link
    const listed = job.isOpen && !job.hiddenAt && !job.company.isSuspended
    const offer = offers.find((row) => row.jobId === job.id)
    return {
      title: job.title,
      company: companyWithClient(job.company.name, job.client),
      // The page of a hidden advert or of a suspended company is not there.
      path: job.hiddenAt || job.company.isSuspended ? null : job.path,
      isOpen: listed,
      url: linkUrl(job, link),
      reward: offer ? terms(offer) : null,
      applied: link.referrals.length,
      rewards: countRewards(link.referrals),
    }
  })
}

const ORDER: RewardStatus[] = ['due', 'waiting', 'paid', 'not_due']

/** "2 × €500, waiting": alike ones are one line, so that none stands for a person. */
function countRewards(referrals: Referral[]) {
  const lines = new Map<string, { status: RewardStatus; reward: RewardTerms; count: number }>()
  for (const referral of referrals) {
    if (referral.status === 'applied') continue
    const reward = terms(referral)
    const key = [referral.status, ...Object.values(reward)].join()
    const line = lines.get(key) ?? { status: referral.status, reward, count: 0 }
    lines.set(key, { ...line, count: line.count + 1 })
  }
  return [...lines.values()].sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.reward.amount - a.reward.amount
  )
}

/** How many people applied to an advert through links. */
export async function referredApplicants(jobId: number) {
  const row = await db
    .from('referrals')
    .join('applications', 'applications.id', 'referrals.application_id')
    .where('applications.job_id', jobId)
    .count('* as total')
    .first()
  return Number(row?.total ?? 0)
}
