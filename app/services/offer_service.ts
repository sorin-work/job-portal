import { createHash } from 'node:crypto'
import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application, { type ApplicationStatus } from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import Offer from '#models/offer'
import type User from '#models/user'
import OfferAnswerNotification from '#mails/offer_answer_notification'
import OfferNotification, { type OfferNews } from '#mails/offer_notification'
import { findGaps, listGaps } from '#domain/advert_gaps'
import { renderMarkdown } from '#domain/markdown'
import {
  ANSWER_REFUSALS,
  OFFER_KEEP_YEARS,
  OFFER_STATEMENT,
  SIGNING_TYPED,
  expiryOf,
  fillPlaceholders,
  moveWithOffer,
  offerState,
  placeholderProblem,
  placeholderValues,
  reminderDue,
  termsProblems,
  type OfferRecord,
  type OfferTerms,
  type WithdrawnBecause,
} from '#domain/offer'
import { isActive } from '#domain/pipeline'
import { mailAddressesOf } from '#services/company_people'
import { signingMethod } from '#services/signing/registry'
import { recordApplicationEvent } from '#services/webhook_service'
import { onlyApplicants, type Team } from '#services/team_scope'

/**
 * Offers. The team writes a draft and sends it, the candidate says yes or
 * no. What was sent never changes: another offer is another row, and
 * sending it withdraws the one before.
 *
 * Every change holds the lock of the application's row, the same one that
 * moving, withdrawing and deleting take. So of a yes and a withdrawal at
 * the same moment one comes first, and the other finds it.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class OfferRefused extends Error {}

const GONE = 'This offer is not here any more.'

/* ---------------------------------------------------------------- loading */

/**
 * The offer the candidate of this application accepted and that still holds,
 * or null. There is at most one; an index sees to it.
 */
export function acceptedOfferOf(
  applicationId: number,
  trx?: TransactionClientContract
): Promise<Offer | null> {
  return Offer.query(trx ? { client: trx } : undefined)
    .where('application_id', applicationId)
    .where('status', 'accepted')
    .first()
}

function withApplication(trx?: TransactionClientContract) {
  return Offer.query(trx ? { client: trx } : undefined).preload('application', (q) =>
    q.preload('job', (job) => job.preload('company'))
  )
}

/** An offer of this company to somebody they reach. 404 for everyone else's. */
export function findForCompany(team: Team, id: unknown) {
  return withApplication()
    .where('id', Number(id) || 0)
    .whereHas('application', (q) =>
      onlyApplicants(
        q.whereHas('job', (job) => job.where('company_id', team.company.id)),
        team
      )
    )
    .firstOrFail()
}

/** An offer this candidate got. Drafts are not found: nobody has been offered anything yet. */
export function findForCandidate(userId: number, id: unknown) {
  return withApplication()
    .where('id', Number(id) || 0)
    .whereNot('status', 'draft')
    .whereHas('application', (q) => q.where('candidate_id', userId))
    .firstOrFail()
}

/** All of an application, the newest first and a draft before those. */
export function offersOf(applicationId: number) {
  return Offer.query().where('application_id', applicationId).orderByRaw('version desc nulls first')
}

/** While a moderator looks into the advert or the company, nobody signs with them. */
function isOnHold({ job }: Application) {
  return job.hiddenAt !== null || job.company.suspendedAt !== null
}

export function stateOf(offer: Offer, application: Application, now = new Date()) {
  return offerState(
    {
      status: offer.status,
      expiresAt: offer.expiresAt?.toJSDate() ?? null,
      onHold: isOnHold(application),
    },
    now
  )
}

/* --------------------------------------------------------------- changing */

type Trx = TransactionClientContract

type Locked = { application: Application; trx: TransactionClientContract }

async function withLock<Result>(
  applicationId: number,
  work: (locked: Locked) => Promise<Result>
): Promise<Result> {
  return db.transaction(async (trx) => {
    const application = await Application.query({ client: trx })
      .where('id', applicationId)
      .forUpdate()
      .preload('job', (q) => q.preload('company'))
      .first()
    if (!application) throw new OfferRefused(GONE)
    return work({ application, trx })
  })
}

/** The offer as it is under the lock, whatever the page of the person says. */
async function withOffer<Result>(
  offer: Offer,
  work: (locked: Locked & { row: Offer }) => Promise<Result>
): Promise<Result> {
  return withLock(offer.applicationId, async (locked) => {
    const row = await Offer.query({ client: locked.trx }).where('id', offer.id).first()
    if (!row) throw new OfferRefused(GONE)
    return work({ ...locked, row })
  })
}

function tellCandidate(offer: Offer, application: Application, news: OfferNews, trx: Trx) {
  if (!application.candidateEmail) return
  return mail.sendLater(
    new OfferNotification(application.candidateEmail, news, offer, application),
    {
      client: trx,
    }
  )
}

/** Asked before the lock is taken: it needs a connection of its own. */
async function teamBehind(offer: Offer) {
  const row = await db
    .from('applications')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .where('applications.id', offer.applicationId)
    .select('jobs.company_id')
    .first()
  const about = { applicationId: offer.applicationId }
  return row ? mailAddressesOf(row.company_id, 'applications', about) : []
}

async function tellTeam(team: string[], offer: Offer, { job }: Application, trx: Trx) {
  if (!team.length) return
  await mail.sendLater(new OfferAnswerNotification(team, job.title, offer), { client: trx })
}

/** Ends an offer that is out: withdrawn, or run out if that came first. */
async function endSent(row: Offer, because: WithdrawnBecause, now: DateTime) {
  if (row.expiresAt! <= now) row.merge({ status: 'expired', endedAt: row.expiresAt })
  else row.merge({ status: 'withdrawn', withdrawnBecause: because, endedAt: now })
  await row.save()
}

function liveOffer(applicationId: number, trx: Trx) {
  return Offer.query({ client: trx })
    .where('application_id', applicationId)
    .whereIn('status', ['sent', 'accepted'])
    .first()
}

const ACCEPTED_ALREADY =
  'The candidate has accepted your offer already. If that no longer holds, call the offer off first.'

/* --------------------------------------------------------------- the draft */

export type OfferDraft = { terms: OfferTerms; body: string }

/** One draft per application: saving again changes it, whoever of the team does it. */
export async function saveDraft(application: Application, author: User, draft: OfferDraft) {
  return withLock(application.id, async ({ application: current, trx }) => {
    refuseUnlessReachable(current)
    const live = await liveOffer(current.id, trx)
    if (live?.status === 'accepted') throw new OfferRefused(ACCEPTED_ALREADY)
    const { terms, body } = draft
    const row =
      (await Offer.query({ client: trx })
        .where('application_id', current.id)
        .where('status', 'draft')
        .first()) ?? new Offer().useTransaction(trx).merge({ createdById: author.id })
    row.merge({
      applicationId: current.id,
      status: 'draft',
      role: terms.role,
      kind: terms.kind,
      payCents: terms.pay.cents,
      payCurrency: terms.pay.currency,
      payPeriod: terms.pay.period,
      hoursPerWeek: terms.hoursPerWeek,
      startDate: DateTime.fromISO(terms.startDate),
      endDate: terms.endDate ? DateTime.fromISO(terms.endDate) : null,
      validUntil: DateTime.fromISO(terms.validUntil),
      body,
    })
    return row.save()
  })
}

/** False when it was sent or deleted in the meantime. */
export async function deleteDraft(offer: Offer) {
  return withLock(offer.applicationId, async ({ trx }) => {
    const deleted = await Offer.query({ client: trx })
      .where('id', offer.id)
      .where('status', 'draft')
      .delete()
    return Number(deleted) > 0
  })
}

function refuseUnlessReachable(application: Application) {
  if (!isActive(application.status) || !application.candidateId || !application.candidateEmail) {
    throw new OfferRefused('This application is closed, so there is nobody to make an offer to.')
  }
}

/* ---------------------------------------------------- what the candidate gets */

export const hashRecord = (record: string) => createHash('sha256').update(record).digest('hex')

export function readRecord(offer: Offer): OfferRecord {
  return JSON.parse(offer.record!)
}

/**
 * A draft as it would go out if this person sent it now, with the hash of
 * it. Sending asks for that hash, so nobody sends what a colleague has
 * changed in the meantime.
 */
export async function previewOf(
  draft: Offer,
  application: Application,
  sender: User,
  trx?: TransactionClientContract
) {
  const last = await Offer.query(trx ? { client: trx } : undefined)
    .where('application_id', application.id)
    .max('version as last')
    .first()
  const { terms } = draft
  const { company, client } = application.job
  const values = placeholderValues(terms, {
    candidate: application.candidateName,
    company: company.name,
    sender: sender.fullName,
  })
  const record: OfferRecord = {
    format: 1,
    offer: draft.id,
    version: (last?.$extras.last ?? 0) + 1,
    company: company.name,
    client,
    candidate: application.candidateName,
    sentBy: sender.fullName,
    terms,
    html: fillPlaceholders(renderMarkdown(draft.body), values),
    signing: signingMethod(),
    statement: OFFER_STATEMENT,
  }
  const text = JSON.stringify(record, null, 2)
  return { record, text, hash: hashRecord(text) }
}

/** What has to be done to a draft before it can go out, in words, or null. */
export function draftProblem(draft: Offer): string | null {
  const [problem] = Object.values(termsProblems(draft.terms))
  if (problem) return problem
  const placeholder = placeholderProblem(draft.body)
  if (placeholder) return placeholder
  const gaps = findGaps(draft.body)
  return gaps.length ? `The text still has gaps: ${listGaps(gaps)}. Fill them in first.` : null
}

/** Freezes a draft as it was previewed. Only sendOffer and the demo data do this. */
export function markSent(
  row: Offer,
  preview: Awaited<ReturnType<typeof previewOf>>,
  sender: User,
  sentAt: DateTime
) {
  const { version, signing, terms } = preview.record
  row.merge({
    status: 'sent',
    version,
    sentById: sender.id,
    record: preview.text,
    recordHash: preview.hash,
    signing,
    sentAt,
    expiresAt: DateTime.fromJSDate(expiryOf(terms.validUntil)),
  })
  return row.save()
}

/**
 * Sends a draft. An offer that is still out is withdrawn by the same
 * commit, so the candidate never has two to choose from, or none. The
 * application moves to "offer" without the email of that stage: this one
 * says more. False when it was sent already, by the first of two clicks.
 */
export async function sendOffer(draft: Offer, sender: User, hash: unknown) {
  return withOffer(draft, async ({ row, application, trx }) => {
    if (row.status !== 'draft') {
      if (row.status === 'sent' && row.recordHash === hash) return false
      throw new OfferRefused('This offer was sent already.')
    }
    refuseUnlessReachable(application)
    if (isOnHold(application)) {
      throw new OfferRefused(
        'No offers can be sent while the advert is hidden or the company is suspended.'
      )
    }
    const problem = draftProblem(row)
    if (problem) throw new OfferRefused(problem)
    const preview = await previewOf(row, application, sender, trx)
    if (preview.hash !== hash) {
      throw new OfferRefused('The draft has changed since you looked at it. Please read it again.')
    }

    const now = DateTime.now()
    const live = await liveOffer(application.id, trx)
    if (live?.status === 'accepted') throw new OfferRefused(ACCEPTED_ALREADY)
    if (live) await endSent(live, 'replaced', now)

    await markSent(row, preview, sender, now)

    const from = application.status
    if (from !== 'offer') {
      application.status = 'offer'
      await application.save()
      await ApplicationStatusChange.create(
        {
          applicationId: application.id,
          fromStatus: from,
          toStatus: 'offer',
          changedById: sender.id,
        },
        { client: trx }
      )
      await recordApplicationEvent('application.moved', application.id, trx)
    }
    await tellCandidate(row, application, 'sent', trx)
    return true
  })
}

/** Takes an offer back that nobody has answered. False when somebody of the team just did. */
export async function withdrawOffer(offer: Offer) {
  return withOffer(offer, async ({ row, application, trx }) => {
    if (row.status === 'withdrawn') return false
    if (row.status === 'accepted') throw new OfferRefused(ACCEPTED_ALREADY)
    const state = stateOf(row, application)
    if (state !== 'open' && state !== 'hold') {
      throw new OfferRefused('This offer is not open any more, so there is nothing to withdraw.')
    }
    await endSent(row, 'company', DateTime.now())
    await tellCandidate(row, application, 'withdrawn', trx)
    return true
  })
}

/**
 * The company says that an accepted offer does not hold any more. That is a
 * note about what the two have settled elsewhere; it ends no contract. What
 * was agreed stays readable, and a new offer can be sent. Not after the
 * hire, which is final.
 */
export async function callOffOffer(offer: Offer) {
  return withOffer(offer, async ({ row, application, trx }) => {
    if (row.status === 'called_off') return false
    if (row.status !== 'accepted') throw new OfferRefused('This offer was not accepted.')
    if (application.status === 'hired') {
      throw new OfferRefused('This applicant is hired, so the offer cannot be called off here.')
    }
    row.merge({ status: 'called_off', endedAt: DateTime.now() })
    await row.save()
    await tellCandidate(row, application, 'called_off', trx)
    return true
  })
}

/* ------------------------------------------------- what the candidate does */

/**
 * The yes. `hash` is of the offer the person had on the screen. False when
 * it was accepted already, by the first of two clicks. `method` is "typed"
 * for a yes on our own page, or the provider that vouches for it.
 */
export async function acceptOffer(
  offer: Offer,
  user: Pick<User, 'id' | 'isVerified'>,
  signature: { name: string; hash: unknown; method: string }
) {
  const team = await teamBehind(offer)
  return withOffer(offer, async ({ row, application, trx }) => {
    if (application.candidateId !== user.id) throw new OfferRefused(GONE)
    if (!user.isVerified) throw new OfferRefused('Please confirm your email address first.')
    if (row.status === 'accepted' && row.recordHash === signature.hash) return false
    const state = stateOf(row, application)
    if (state !== 'open') throw new OfferRefused(ANSWER_REFUSALS[state])
    if (!isActive(application.status)) {
      throw new OfferRefused('This application is closed, and so is the offer.')
    }
    if (row.signing !== signature.method) {
      throw new OfferRefused('This offer has to be signed in another way. Please reload the page.')
    }
    if (row.recordHash !== signature.hash) {
      throw new OfferRefused('This is not the offer you were looking at. Please read it again.')
    }
    row.merge({ status: 'accepted', acceptedAt: DateTime.now(), signedName: signature.name })
    await row.save()
    await tellTeam(team, row, application, trx)
    await tellCandidate(row, application, 'accepted', trx)
    return true
  })
}

export function acceptByTyping(offer: Offer, user: User, name: string, hash: unknown) {
  return acceptOffer(offer, user, { name, hash, method: SIGNING_TYPED })
}

/** The no. Possible while the offer is on hold, too. */
export async function declineOffer(offer: Offer, user: User, reason: string | null) {
  const team = await teamBehind(offer)
  return withOffer(offer, async ({ row, application, trx }) => {
    if (application.candidateId !== user.id) throw new OfferRefused(GONE)
    if (row.status === 'declined') return false
    const state = stateOf(row, application)
    if (state === 'accepted') {
      throw new OfferRefused(
        'You have accepted this offer already. Please talk to the company if that has changed.'
      )
    }
    if (state !== 'open' && state !== 'hold') throw new OfferRefused(ANSWER_REFUSALS[state])
    row.merge({ status: 'declined', endedAt: DateTime.now(), declineReason: reason })
    await row.save()
    await tellTeam(team, row, application, trx)
    return true
  })
}

/* ------------------------------------------ what happens to the application */

/**
 * Called by moveApplication, which holds the lock. Answers why the move is
 * not possible, or null; a rejection takes an open offer along.
 */
export async function offerBeforeMove(applicationId: number, to: ApplicationStatus, trx: Trx) {
  const live = await liveOffer(applicationId, trx)
  if (!live) return null
  const now = DateTime.now()
  const over = live.status === 'sent' && live.expiresAt! <= now
  const move = moveWithOffer(over ? null : live.status === 'accepted' ? 'accepted' : 'open', to)
  if ('refused' in move) return move.refused
  if (move.withdraw) await endSent(live, 'rejected', now)
  return null
}

/**
 * The candidate withdraws the application, and with it goes an open offer.
 * One they accepted stays as it is: a click here undoes no agreement. Takes
 * the lock, so call it before anything else in the transaction.
 */
export async function endOffersWithApplication(applicationId: number, trx: Trx) {
  await trx.from('applications').where('id', applicationId).forUpdate().select('id')
  const live = await liveOffer(applicationId, trx)
  if (live?.status === 'sent') await endSent(live, 'application', DateTime.now())
}

/**
 * The candidate deletes their account. An offer that was ever accepted stays
 * with the company, which has an agreement with this person and may have to
 * prove it: the names, the terms, the text, the time and the hash. Every
 * other offer goes, whatever it said. Returns the sessions at a signing
 * provider that nobody needs any more.
 */
export async function forgetOffersOf(applicationIds: number[], trx: Trx) {
  // In order, like everyone who locks more than one.
  await trx
    .from('applications')
    .whereIn('id', applicationIds)
    .orderBy('id')
    .forUpdate()
    .select('id')
  const offers = trx.from('offers').whereIn('application_id', applicationIds).select('id')
  const sessions = await trx
    .from('offer_signings')
    .whereIn('offer_id', offers.clone())
    .where('status', 'pending')
    .whereNotNull('session_id')
    .select('provider', 'session_id')
  await trx.from('offer_signings').whereIn('offer_id', offers.clone()).delete()
  await trx
    .from('offers')
    .whereIn('application_id', applicationIds)
    .whereNull('accepted_at')
    .delete()
  return sessions.map((row) => ({
    provider: row.provider as string,
    sessionId: row.session_id as string,
  }))
}

/* ------------------------------------------------------------ by the clock */

/** One round: ends what ran out, reminds once, and forgets what was kept long enough. */
export async function workOnOffers(now = DateTime.now()) {
  const expired = await eachSent(
    (query) => query.where('expires_at', '<=', now.toJSDate()),
    async ({ row, application, trx, team }) => {
      if (row.expiresAt! > now) return false
      row.merge({ status: 'expired', endedAt: row.expiresAt })
      await row.save()
      if (isActive(application.status)) await tellTeam(team, row, application, trx)
      return true
    }
  )
  const reminded = await eachSent(
    (query) =>
      query
        .whereNull('reminded_at')
        .where('expires_at', '>', now.toJSDate())
        .where('expires_at', '<=', now.plus({ days: 2 }).toJSDate()),
    async ({ row, application, trx }) => {
      const dates = {
        sentAt: row.sentAt!.toJSDate(),
        expiresAt: row.expiresAt!.toJSDate(),
        remindedAt: row.remindedAt?.toJSDate() ?? null,
      }
      if (!reminderDue(dates, now.toJSDate())) return false
      if (stateOf(row, application, now.toJSDate()) !== 'open') return false
      row.remindedAt = now
      await row.save()
      await tellCandidate(row, application, 'reminder', trx)
      return true
    }
  )
  const forgotten = await Offer.query()
    .whereNotNull('accepted_at')
    .whereHas('application', (q) =>
      q.where('anonymised_at', '<', now.minus({ years: OFFER_KEEP_YEARS }).toJSDate())
    )
    .delete()
  return { expired, reminded, forgotten: Number(forgotten) }
}

async function eachSent(
  which: (query: ReturnType<typeof Offer.query>) => unknown,
  work: (locked: Locked & { row: Offer; team: string[] }) => Promise<boolean>
) {
  const query = Offer.query().where('status', 'sent').orderBy('id')
  which(query)
  let done = 0
  for (const offer of await query) {
    const team = await teamBehind(offer)
    const changed = await withOffer(offer, async (locked) =>
      // Answered while the others were being looked at.
      locked.row.status === 'sent' ? work({ ...locked, team }) : false
    ).catch((error) => {
      if (!(error instanceof OfferRefused)) {
        logger.error({ err: error, offer: offer.id }, 'could not work on an offer')
      }
      return false
    })
    if (changed) done += 1
  }
  return done
}
