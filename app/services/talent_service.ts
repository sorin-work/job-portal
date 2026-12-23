import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import User from '#models/user'
import Company from '#models/company'
import CandidateProfile from '#models/candidate_profile'
import ContactRequest from '#models/contact_request'
import TalentCompanyChoice from '#models/talent_company_choice'
import TalentProfile from '#models/talent_profile'
import { companyKey, companyKeys, sameCompany } from '#domain/company_key'
import { guessCountry } from '#domain/countries'
import { tagSlug } from '#domain/slug'
import {
  MAX_HIDDEN_COMPANIES,
  companyVisibility,
  isWithheldSkill,
  publicCandidate,
  switchOnProblem,
  talentSearchText,
  type TalentSource,
} from '#domain/talent'
import type { TalentSearch } from '#domain/talent_search'
import { validFieldsOf } from '#services/general_interview_service'
import { PER_PAGE } from '#services/job_search_service'
import { closeToSearch, joinSearch, meaningOfSearch } from '#services/meaning/search'
import { profileChanged } from '#services/meaning/tracking'
import { loadStructuredProfile, loadStructuredProfiles } from '#services/profile_service'
import { labelsAfterHiding } from '#services/label_removal'
import { placesAfterHiding } from '#services/project_places'

/**
 * The talent pool: who is in it, who may see them, and keeping what the
 * search looks at in step with the profile.
 *
 * Whoever changes a candidate's settings or requests locks the user's row
 * first, like a change to the profile does. That way nobody is asked after
 * switching off, and nothing is added to an account being deleted.
 */

export class TalentRefused extends Error {}

/**
 * The people this company may see. Every read on behalf of a company starts
 * here, also counts and paging, so that somebody who hides looks exactly
 * like somebody who does not exist.
 */
export function visibleTo(
  company: Pick<Company, 'name' | 'slug'>,
  trx?: TransactionClientContract
) {
  const query = TalentProfile.query({ client: trx })
    .whereNotNull('talent_profiles.visible_since')
    .whereExists((sub) =>
      sub
        .from('users')
        .whereColumn('users.id', 'talent_profiles.user_id')
        .where('users.role', 'candidate')
        .whereNotNull('users.email_verified_at')
    )
  // sameCompany from app/domain/company_key.ts, in SQL.
  for (const key of companyKeys(company)) {
    query.whereRaw(
      `NOT EXISTS (
        SELECT 1 FROM unnest(talent_profiles.hidden_keys) AS hidden(key)
        WHERE starts_with(hidden.key || ' ', ?) OR starts_with(?, hidden.key || ' ')
      )`,
      [`${key} `, `${key} `]
    )
  }
  return query
}

async function isInPoolOf(company: Company, userId: number, trx: TransactionClientContract) {
  return (await visibleTo(company, trx).where('user_id', userId).first()) !== null
}

/**
 * The filters hold for everybody. The words find those who have them, and if the
 * app matches by meaning also people who say the same in other words. These
 * have `$extras.by_meaning` and come last, so nobody loses a place to them.
 */
export async function searchTalent(company: Company, search: TalentSearch) {
  const query = visibleTo(company)
  const { state, meaning } = await meaningOfSearch(company, search.q)
  const close = meaning && closeToSearch(meaning)
  const hasWords = "talent_profiles.search_vector @@ websearch_to_tsquery('english', ?)"

  // As in the job search: words that all mean nothing are ignored.
  if (search.q) {
    query.whereRaw(
      `(numnode(websearch_to_tsquery('english', ?)) = 0 OR ${hasWords}${close ? ` OR ${close.sql} >= ?` : ''})`,
      [search.q, search.q, ...(close ? [...close.bindings, close.floor] : [])]
    )
  }
  for (const skill of search.skills) {
    query.whereExists((sub) => {
      sub
        .from('candidate_skills')
        .join('tags', 'tags.id', 'candidate_skills.tag_id')
        .whereColumn('candidate_skills.user_id', 'talent_profiles.user_id')
        .where('tags.slug', tagSlug(skill))
        .whereRaw('NOT candidate_skills.tag_id = ANY(talent_profiles.withheld_tag_ids)')
      if (search.years) sub.where('candidate_skills.years', '>=', search.years)
    })
  }
  if (search.country) query.where('talent_profiles.country', search.country)

  if (meaning && close) {
    joinSearch(query, meaning)
    query
      .select('talent_profiles.*')
      .select(db.raw(`NOT (${hasWords}) AS by_meaning`, [search.q]))
      .orderByRaw(`(${hasWords}) desc`, [search.q])
      // Only among those: whoever has the words is ordered as always, also
      // people who did not agree to this and have no vector.
      .orderByRaw(`CASE WHEN NOT (${hasWords}) THEN ${close.sql} END desc nulls last`, [
        search.q,
        ...close.bindings,
      ])
  }
  if (search.q) {
    query.orderByRaw(
      "ts_rank(talent_profiles.search_vector, websearch_to_tsquery('english', ?)) desc",
      [search.q]
    )
  }
  const result = await query
    .orderBy('talent_profiles.visible_since', 'desc')
    .orderBy('talent_profiles.user_id', 'desc')
    .paginate(search.page, PER_PAGE)
  return { result, meaning: state }
}

/** What publicCandidate needs to know about each of these people. */
export async function loadTalentSources(
  rows: TalentProfile[],
  trx?: TransactionClientContract
): Promise<TalentSource[]> {
  const ids = rows.map((row) => row.userId)
  const users = await User.query({ client: trx }).whereIn('id', ids).preload('profile')
  const profiles = await loadStructuredProfiles(ids, trx)
  const interviews = await validFieldsOf(ids, trx)
  return rows.map((row) => {
    const user = users.find((other) => other.id === row.userId)!
    return {
      publicId: row.publicId,
      fullName: user.fullName,
      phone: user.profile?.phone ?? null,
      headline: user.profile?.headline ?? null,
      summary: user.profile?.summary ?? null,
      location: user.profile?.location ?? null,
      country: row.country,
      showEmployers: row.showEmployers,
      showInterviews: row.showInterviews,
      generalInterviews: interviews.get(row.userId) ?? [],
      profile: profiles.get(row.userId)!,
    }
  })
}

/**
 * Works out again what the search looks at and who the candidate hides
 * from. Call it after every change to anything on the profile; it does
 * nothing for people who are not in the pool. The vector of the profile, which
 * others may have as well, is told from here too.
 */
export async function refreshTalentProfile(userId: number, trx?: TransactionClientContract) {
  return change(userId, trx, async (client) => {
    await profileChanged(userId, client)
    const row = await TalentProfile.query({ client }).where('user_id', userId).first()
    if (!row?.visibleSince) return

    const [source] = await loadTalentSources([row], client)
    const choices = await TalentCompanyChoice.query({ client }).where('user_id', userId)
    const hiddenKeys = companyVisibility(source.profile.experiences, choices)
      .filter((company) => company.hidden)
      .map((company) => company.key)
    row.merge({
      hiddenKeys,
      withheldTagIds: source.profile.skills
        .filter((skill) => isWithheldSkill(skill.name, source))
        .map((skill) => skill.tagId),
      searchText: talentSearchText(publicCandidate(source, new Date())),
    })
    await row.save()

    // A company that is hidden from now on gets no answer any more.
    const open = await ContactRequest.query({ client })
      .where('candidate_id', userId)
      .where('status', 'pending')
      .preload('company')
    const hidden = open.filter((request) =>
      companyKeys(request.company).some((key) =>
        hiddenKeys.some((other) => sameCompany(key, other))
      )
    )
    await endRequests(
      hidden.map((request) => request.id),
      client
    )
    await placesAfterHiding(userId, (company) => isInPoolOf(company, userId, client), client)
    await labelsAfterHiding(userId, (company) => isInPoolOf(company, userId, client), client)
  })
}

/**
 * The candidate's settings; nothing is stored until they save something.
 * The country is a guess from the profile until then.
 */
export async function talentSettings(user: User, trx?: TransactionClientContract) {
  const row = await TalentProfile.query({ client: trx }).where('user_id', user.id).first()
  if (row) return row
  const profile = await CandidateProfile.query({ client: trx }).where('user_id', user.id).first()
  return new TalentProfile().merge({
    userId: user.id,
    country: guessCountry(profile?.location),
    showEmployers: false,
    showInterviews: false,
    visibleSince: null,
  })
}

/** Everything the candidate's own page about the pool shows. */
export async function talentOverview(user: User) {
  const settings = await talentSettings(user)
  const [source] = await loadTalentSources([settings])
  const choices = await TalentCompanyChoice.query().where('user_id', user.id).orderBy('id')
  return {
    settings,
    source,
    companies: companyVisibility(source.profile.experiences, choices),
    problem: switchOnProblem({ emailVerified: user.isVerified, profile: source.profile }),
  }
}

export async function saveTalentSettings(
  user: User,
  {
    showInterviews,
    ...data
  }: {
    country: string | null
    showEmployers: boolean
    /** Stays what it was when left out. */
    showInterviews?: boolean
  },
  client?: TransactionClientContract
) {
  await change(user.id, client, async (trx) => {
    const settings = await talentSettings(user, trx)
    settings.useTransaction(trx)
    await settings
      .merge({ ...data, showInterviews: showInterviews ?? settings.showInterviews })
      .save()
    await refreshTalentProfile(user.id, trx)
  })
}

export async function switchOn(user: User, client?: TransactionClientContract) {
  await change(user.id, client, async (trx) => {
    const problem = switchOnProblem({
      emailVerified: user.isVerified,
      profile: await loadStructuredProfile(user.id, trx),
    })
    if (problem) throw new TalentRefused(problem)
    const settings = await talentSettings(user, trx)
    if (settings.visibleSince) return
    settings.useTransaction(trx)
    await settings.merge({ visibleSince: DateTime.now() }).save()
    await refreshTalentProfile(user.id, trx)
  })
}

/**
 * Out of the pool at once, and every request still waiting ends. What was
 * shared with a yes stays with the company.
 */
export async function switchOff(user: User) {
  await change(user.id, undefined, async (trx) => {
    await TalentProfile.query({ client: trx }).where('user_id', user.id).update({
      visible_since: null,
      hidden_keys: [],
      withheld_tag_ids: [],
      search_text: '',
      updated_at: new Date(),
    })
    const open = await trx
      .from('contact_requests')
      .where('candidate_id', user.id)
      .where('status', 'pending')
      .select('id')
    await endRequests(
      open.map((row) => row.id as number),
      trx
    )
    await placesAfterHiding(user.id, async () => false, trx)
    await labelsAfterHiding(user.id, async () => false, trx)
  })
}

/** Hides from a company, or lets one see the candidate again. */
export async function setCompanyHidden(user: User, name: string, hidden: boolean) {
  const key = companyKey(name)
  if (!key) throw new TalentRefused('Write the name of the company.')

  await change(user.id, undefined, async (trx) => {
    const { experiences } = await loadStructuredProfile(user.id, trx)
    const isDefault = companyVisibility(experiences, []).some((company) => company.key === key)
    const mine = () => TalentCompanyChoice.query({ client: trx }).where('user_id', user.id)

    await mine().where('key', key).delete()
    // Only what differs from the default is worth a row.
    if (hidden !== isDefault) {
      const added = await mine().where('hidden', true)
      if (hidden && added.length >= MAX_HIDDEN_COMPANIES) {
        throw new TalentRefused(
          `You can add up to ${MAX_HIDDEN_COMPANIES} companies. Remove one first.`
        )
      }
      await TalentCompanyChoice.create({ userId: user.id, name, key, hidden }, { client: trx })
    }
    await refreshTalentProfile(user.id, trx)
  })
}

async function endRequests(ids: number[], trx: TransactionClientContract) {
  if (!ids.length) return
  await trx
    .from('contact_requests')
    .whereIn('id', ids)
    .update({ status: 'ended', updated_at: new Date() })
}

/** Runs the work in a transaction with the user's row locked. */
async function change<T>(
  userId: number,
  trx: TransactionClientContract | undefined,
  work: (trx: TransactionClientContract) => Promise<T>
): Promise<T> {
  const run = async (client: TransactionClientContract) => {
    await User.query({ client }).where('id', userId).forUpdate().firstOrFail()
    return work(client)
  }
  return trx ? run(trx) : db.transaction(run)
}
