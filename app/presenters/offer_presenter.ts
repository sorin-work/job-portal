import type Application from '#models/application'
import type Offer from '#models/offer'
import type User from '#models/user'
import { formatCalendarDate } from '#domain/availability'
import { SIGNING_TYPED, describeTerms, type OfferRecord } from '#domain/offer'
import { isActive } from '#domain/pipeline'
import type { Seat } from '#services/company_people'
import { draftProblem, offersOf, previewOf, readRecord, stateOf } from '#services/offer_service'
import { signingProviderNamed } from '#services/signing/registry'

/** The offer as both sides read it, from the record and not from today's names. */
function documentOf(record: OfferRecord) {
  return {
    version: record.version,
    company: record.company,
    client: record.client,
    candidate: record.candidate,
    sentBy: record.sentBy,
    role: record.terms.role,
    terms: describeTerms(record.terms),
    validUntil: formatCalendarDate(record.terms.validUntil),
    html: record.html,
    statement: record.statement,
  }
}

/** What happened to it. The same facts for both sides. */
function historyOf(offer: Offer) {
  return {
    hash: offer.recordHash,
    sentAt: offer.sentAt?.toISO() ?? null,
    acceptedAt: offer.acceptedAt?.toISO() ?? null,
    endedAt: offer.endedAt?.toISO() ?? null,
    signedName: offer.signedName,
    typed: offer.signing === SIGNING_TYPED,
  }
}

function lineOf(offer: Offer, application: Application) {
  return {
    id: offer.id,
    version: offer.version,
    state: stateOf(offer, application),
    validUntil: formatCalendarDate(offer.terms.validUntil),
  }
}

/** On the applicant's page. Needs the job; loads its company. */
export async function offersForEmployer(application: Application) {
  await application.job.load('company')
  const offers = await offersOf(application.id)
  return {
    canDraft:
      isActive(application.status) &&
      application.candidateId !== null &&
      !offers.some((offer) => offer.status === 'accepted'),
    offers: offers.map((offer) => lineOf(offer, application)),
  }
}

/** On the candidate's page of the application: the latest that was sent. */
export async function offerLinkForCandidate(application: Application) {
  const offers = await offersOf(application.id)
  const latest = offers.find((offer) => offer.status !== 'draft')
  return latest ? lineOf(latest, application) : null
}

/** Who signs it, in words, or null for a yes on our own page. The provider may be switched off by now. */
function providerOf({ signing }: Offer) {
  if (signing === null || signing === SIGNING_TYPED) return null
  return signingProviderNamed(signing)?.label ?? 'another service'
}

export async function offerPageForEmployer(offer: Offer, viewer: User, membership: Seat) {
  const { application } = offer
  const mayBind = membership.may('offers.send')
  const isDraft = offer.status === 'draft'
  const preview = isDraft ? await previewOf(offer, application, viewer) : null
  const state = stateOf(offer, application)
  const offers = await offersOf(application.id)
  const others = offers.filter((other) => other.id !== offer.id)
  const reachable = isActive(application.status) && application.candidateId !== null
  const accepted = offers.some((other) => other.status === 'accepted')
  return {
    offer: {
      id: offer.id,
      state,
      ...historyOf(offer),
      declineReason: offer.declineReason,
      withdrawnBecause: offer.withdrawnBecause,
    },
    document: documentOf(preview?.record ?? readRecord(offer)),
    draft: preview && {
      hash: preview.hash,
      problem: draftProblem(offer),
      replaces: others.some((other) => stateOf(other, application) === 'open'),
    },
    application: {
      id: application.id,
      name: application.candidateName,
      status: application.status,
      job: application.job.title,
      deleted: application.anonymisedAt !== null,
    },
    others: others.map((other) => lineOf(other, application)),
    provider: providerOf(offer),
    /** Whether they may send offers at all, whatever the state of this one. */
    mayBind,
    can: {
      send: isDraft && mayBind && reachable,
      withdraw: mayBind && (state === 'open' || state === 'hold'),
      callOff: mayBind && state === 'accepted' && application.status !== 'hired',
      change: !isDraft && reachable && !accepted,
    },
  }
}

export async function offerPageForCandidate(offer: Offer, viewer: User) {
  const { application } = offer
  const offers = await offersOf(application.id)
  const others = offers.filter((other) => other.id !== offer.id && other.status !== 'draft')
  return {
    offer: {
      id: offer.id,
      state: stateOf(offer, application),
      ...historyOf(offer),
      declineReason: offer.declineReason,
      // That the applicant was rejected is on the application, in better words.
      replaced: offer.withdrawnBecause === 'replaced',
      byCandidate: offer.withdrawnBecause === 'application',
    },
    document: documentOf(readRecord(offer)),
    application: { id: application.id, status: application.status, job: application.job.title },
    others: others.map((other) => lineOf(other, application)),
    emailConfirmed: viewer.isVerified,
    provider: providerOf(offer),
  }
}

/** An accepted offer on paper. The same page for both sides. */
export function printedOffer(offer: Offer, back: string) {
  return {
    back,
    document: documentOf(readRecord(offer)),
    offer: { id: offer.id, state: offer.status, ...historyOf(offer) },
    provider: providerOf(offer),
  }
}
