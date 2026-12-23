import type { Match } from '#domain/matching'
import { contactStatus, type ContactStatus } from '#domain/contact_requests'
import { talentCard, type TalentCard } from '#domain/talent'
import type { ApplicationStatus } from '#models/application'
import type { shortlist } from '#services/shortlist_service'

export type ShortlistRow =
  | {
      type: 'applicant'
      id: number
      name: string
      status: ApplicationStatus
      createdAt: string
      match: Match
    }
  | {
      type: 'pool'
      candidate: TalentCard
      asked: ContactStatus | null
      match: Match
      /** Only there because of what they do, without a skill of the advert. */
      byMeaning?: true
    }

/**
 * For the company. Of somebody from the pool it gets what the search shows
 * and nothing else: no user id, and no hint that they applied as well. The
 * headline of applicants is left out for the same reason: it is the first line
 * of somebody from the pool, so the same person would stand here twice with the
 * same words, once with the name.
 */
export function serializeShortlist(list: Awaited<ReturnType<typeof shortlist>>) {
  const now = new Date()
  const rows = list.entries.flatMap(({ item, match }): ShortlistRow[] => {
    if (item.type === 'pool') {
      const request = list.lastRequests.get(item.userId)
      const asked = request
        ? contactStatus({ status: request.status, expiresAt: request.expiresAt.toJSDate() }, now)
        : null
      const row = { type: 'pool' as const, candidate: talentCard(item.source, now), asked, match }
      return [item.byMeaning ? { ...row, byMeaning: true } : row]
    }
    const application = list.applications.get(item.id)
    if (!application) return []
    return [
      {
        type: 'applicant',
        id: application.id,
        name: application.candidateName,
        status: application.status,
        createdAt: application.createdAt.toISO()!,
        match,
      },
    ]
  })
  return {
    rows,
    isOpen: list.isOpen,
    counts: list.counts,
    poolIsCut: list.poolIsCut,
    unknown: list.unknown,
    byMeaning: list.byMeaning,
    meta: { currentPage: list.currentPage, lastPage: list.lastPage },
  }
}
