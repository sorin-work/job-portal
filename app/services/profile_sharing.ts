import { createHash, randomBytes } from 'node:crypto'
import { DateTime } from 'luxon'
import encryption from '@adonisjs/core/services/encryption'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CandidatePreference from '#models/candidate_preference'
import CandidateProfile from '#models/candidate_profile'
import ProfileShare from '#models/profile_share'
import SkillTest from '#models/skill_test'
import User from '#models/user'
import { calendarDate } from '#domain/availability'
import { monthOf } from '#domain/profile'
import {
  SHARE_LIMITS,
  dayAfter,
  endProblem,
  lineProblem,
  nameWithoutContacts,
  sharedProfile,
  tidyLine,
  withoutContacts,
  type ShareChoice,
  type ShareableFacts,
  type SharedProfile,
} from '#domain/shared_profile'
import { serializeOpenAvailability } from '#presenters/availability_presenter'
import { identityBadgeFor } from '#services/identity/verification_service'
import { absoluteUrl } from '#services/links'
import { loadStructuredProfile } from '#services/profile_service'
import { shownTests } from '#services/skill_test_service'

/**
 * Links with which candidates show a part of their profile to anybody. What a
 * page shows is worked out when it is opened, so that a change of the profile,
 * of the choice or of a check is there at once.
 */

/** What is wrong with the form, and the field to show it at. */
export class ShareRefused extends Error {
  constructor(
    readonly field: 'form' | 'line' | 'endsOn',
    message: string
  ) {
    super(message)
  }
}

export type ShareInput = {
  name: string
  shows: ShareChoice
  line: string | null
  endsOn: string
}

const TOKEN = 'profile-share'
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')

/**
 * 192 random bits. The hash finds the link; the sealed copy is there because
 * people need the address again, for the next agency or the next CV. With a
 * hash alone they would have to make another link each time, and the forgotten
 * ones would stay open. A copy of the database without APP_KEY opens nothing.
 */
function newToken() {
  const token = randomBytes(24).toString('base64url')
  return { tokenHash: hashOf(token), tokenSealed: encryption.encrypt(token, undefined, TOKEN) }
}

/** The address, or null when the link is over or APP_KEY was changed since. */
export function shareUrl(share: ProfileShare) {
  const token = share.tokenSealed && encryption.decrypt<string>(share.tokenSealed, TOKEN)
  return token ? absoluteUrl(`/shared/${token}`) : null
}

/** Links that work today. */
function working(trx?: TransactionClientContract) {
  return ProfileShare.query({ client: trx })
    .whereNull('ended_at')
    .where('ends_on', '>=', calendarDate())
}

/* -------------------------------------------------------- for the visitor */

/**
 * What stands behind an address, or null. Unknown, ended, run out and gone
 * with an account are one answer, because they are one query.
 */
export async function openShare(
  token: string
): Promise<{ share: ProfileShare; page: SharedProfile } | null> {
  const share = await working().where('token_hash', hashOf(token)).preload('user').first()
  // The account can go between the two queries.
  if (!share?.user) return null
  const page = sharedProfile({
    facts: await factsOf(share.user),
    choice: share.shows,
    line: share.line,
    endsOn: share.endsOn.toISODate()!,
  })
  return { share, page }
}

/** One more, and nothing about who or when. */
export async function countVisit(share: ProfileShare) {
  await db.from('profile_shares').where('id', share.id).increment('visits', 1)
}

/**
 * Everything a link of this person could show, field by field. The rules about
 * tests and identity checks are not made here: `shownTests` and
 * `identityBadgeFor` give out what may be seen today.
 */
export async function factsOf(user: User): Promise<ShareableFacts> {
  const profile = await CandidateProfile.find(user.id)
  const { skills, experiences, educations, links } = await loadStructuredProfile(user.id)
  const availability = serializeOpenAvailability(await CandidatePreference.find(user.id))
  const badge = await identityBadgeFor(user.id)
  const tests = await shownTests([user.id])
  const mine = tests.get(user.id) ?? new Map<string, string>()
  const passed = await SkillTest.query()
    .whereIn('slug', [...mine.keys()])
    .orderByRaw('lower(name)')

  const phone = profile?.phone ?? null
  const text = (value: string) => withoutContacts(value, phone)
  const maybe = (value: string | null | undefined) => (value ? text(value) : null)
  return {
    fullName: user.fullName,
    headline: maybe(profile?.headline),
    skills: skills.map(({ name, level, years }) => ({ name: text(name), level, years })),
    experiences: experiences.map((job) => ({
      title: text(job.title),
      company: nameWithoutContacts(job.company, phone),
      location: maybe(job.location),
      startMonth: job.startMonth,
      endMonth: job.endMonth,
      description: maybe(job.description),
    })),
    educations: educations.map((study) => ({
      school: nameWithoutContacts(study.school, phone),
      degree: maybe(study.degree),
      field: maybe(study.field),
      startYear: study.startYear,
      endYear: study.endYear,
    })),
    availability: availability && {
      availableFrom: availability.availableFrom,
      hoursPerWeek: availability.hoursPerWeek,
      employmentTypes: availability.employmentTypes,
      remotePolicies: availability.remotePolicies,
      timeZone: availability.timeZone,
    },
    tests: passed.map((test) => ({ name: test.name, month: mine.get(test.slug)! })),
    // "Names differ" is for companies that have both names in front of them.
    // Here it would only be a doubt, so there is nothing instead.
    identity: badge?.name === 'matches' ? monthOf(new Date(badge.verifiedAt)) : null,
    links: (links ?? []).flatMap(({ url, confirmed }) => (confirmed ? [{ url, confirmed }] : [])),
  }
}

/* ---------------------------------------------------------- for the owner */

/** The newest first, with those that ended lately. */
export function sharesOf(userId: number) {
  return ProfileShare.query().where('user_id', userId).orderBy('id', 'desc')
}

/** One that can still be changed. Somebody else's is not found. */
export function workingShare(userId: number, id: number, trx?: TransactionClientContract) {
  return working(trx).where({ id, user_id: userId }).firstOrFail()
}

function checked(input: ShareInput) {
  const line = tidyLine(input.line ?? '')
  const badEnd = endProblem(input.endsOn)
  if (badEnd) throw new ShareRefused('endsOn', badEnd)
  const badLine = lineProblem(line)
  if (badLine) throw new ShareRefused('line', badLine)
  return {
    name: input.name,
    shows: input.shows,
    line: line || null,
    endsOn: DateTime.fromISO(input.endsOn),
  }
}

export async function createShare(
  userId: number,
  input: ShareInput,
  outer?: TransactionClientContract
) {
  const attributes = checked(input)
  return (outer ?? db).transaction(async (trx) => {
    // One after the other, or two clicks could get past the limit together.
    // None is made for an account that is being deleted.
    await User.query({ client: trx }).where('id', userId).forUpdate().firstOrFail()
    const live = await working(trx).where('user_id', userId)
    if (live.length >= SHARE_LIMITS.live) {
      throw new ShareRefused(
        'form',
        `You have ${SHARE_LIMITS.live} links that work, which is the limit. End one first.`
      )
    }
    return ProfileShare.create({ userId, ...attributes, ...newToken() }, { client: trx })
  })
}

/** The address stays the same, and whoever opens it next sees the change. */
export async function changeShare(userId: number, id: number, input: ShareInput) {
  return db.transaction(async (trx) => {
    const share = await working(trx).where({ id, user_id: userId }).forUpdate().firstOrFail()
    return share.merge(checked(input)).save()
  })
}

/** For good. A second click finds nothing left to do. */
export async function endShare(userId: number, id: number) {
  await ProfileShare.query().where({ id, user_id: userId }).firstOrFail()
  await end(id)
}

/** What led to it goes, and the line, which is of no use to anybody any more. */
function end(id: number) {
  return ProfileShare.query()
    .where('id', id)
    .whereNull('ended_at')
    .update({ token_hash: null, token_sealed: null, line: null, ended_at: new Date() })
}

/** For whoever runs the site, with an address that somebody complained about. */
export async function endShareAt(address: string) {
  const token = address.trim().split(/[?#]/)[0].split('/').findLast(Boolean) ?? ''
  const share = await ProfileShare.findBy('token_hash', hashOf(token))
  if (!share) return null
  await end(share.id)
  return share
}

/** For the scheduler: closes links that ran out and deletes those of a month ago. */
export async function tidyShares(now = new Date()) {
  const today = calendarDate(now)
  // They stopped with their last day, not when this looks.
  await db.rawQuery(
    `UPDATE profile_shares
    SET token_hash = NULL, token_sealed = NULL, line = NULL,
      ended_at = (ends_on + 1)::timestamp AT TIME ZONE 'UTC'
    WHERE ended_at IS NULL AND ends_on < ?`,
    [today]
  )
  const [deleted] = await ProfileShare.query()
    .where('ended_at', '<', new Date(`${dayAfter(today, -SHARE_LIMITS.keepDays)}T00:00:00Z`))
    .delete()
  return Number(deleted ?? 0)
}
