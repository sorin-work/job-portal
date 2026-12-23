import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CandidateLink from '#models/candidate_link'
import type { SuggestedLink } from '#domain/cv_import'
import { PROFILE_LIMITS, monthOf, type ProfileLink } from '#domain/profile'

/**
 * The links on a profile. They say who somebody is, so they are part of what a
 * company gets with an application and never of the talent pool.
 */

export async function loadLinks(userIds: number[], trx?: TransactionClientContract) {
  const rows = await CandidateLink.query({ client: trx }).whereIn('user_id', userIds).orderBy('id')
  const links = new Map<number, ProfileLink[]>()
  for (const { id, userId, url, confirmedAt } of rows) {
    const confirmed = confirmedAt ? { confirmed: monthOf(confirmedAt.toJSDate()) } : {}
    links.set(userId, [...(links.get(userId) ?? []), { id, url, ...confirmed }])
  }
  return links
}

/** Whether another profile says "confirmed" about one of these GitHub accounts. */
export async function confirmedElsewhere(userId: number, links: SuggestedLink[]) {
  const ids = links.flatMap(({ githubId }) => githubId ?? [])
  if (!ids.length) return new Set<number>()
  const rows = await CandidateLink.query().whereIn('github_id', ids).whereNot('user_id', userId)
  return new Set(rows.map((row) => row.githubId!))
}

/**
 * Puts links on a profile, in the caller's transaction, which has locked the
 * user. A GitHub account speaks for one profile, the one it was used for last;
 * another one keeps the link and loses the confirmation. False without room.
 */
export async function saveLinks(
  userId: number,
  links: SuggestedLink[],
  trx: TransactionClientContract
): Promise<boolean> {
  // The same order everywhere, so that two people saving at once cannot block each other.
  const inOrder = [...links].sort((a, b) => (b.githubId ?? 0) - (a.githubId ?? 0))
  for (const { url, githubId, confirmedAt } of inOrder) {
    if (githubId) {
      await trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?))', [`github:${githubId}`])
      // On one's own profile, too: the account may have another name by now.
      await CandidateLink.query({ client: trx })
        .where({ github_id: githubId, user_id: userId })
        .whereNot('url', url)
        .delete()
      await CandidateLink.query({ client: trx })
        .where('github_id', githubId)
        .whereNot('user_id', userId)
        .update({ github_id: null, confirmed_at: null })
    }
    const link =
      (await CandidateLink.query({ client: trx }).where({ user_id: userId, url }).first()) ??
      new CandidateLink().merge({ userId, url }).useTransaction(trx)
    if (githubId) {
      link.merge({ githubId, confirmedAt: DateTime.fromISO(confirmedAt!) })
    }
    await link.save()
  }
  const row = await trx.from('candidate_links').where('user_id', userId).count('* as total').first()
  return Number(row.total) <= PROFILE_LIMITS.links
}

/** False when there is no such link on this profile. */
export async function removeLink(userId: number, id: number) {
  const [deleted] = await CandidateLink.query().where({ id, user_id: userId }).delete()
  return Number(deleted) > 0
}
