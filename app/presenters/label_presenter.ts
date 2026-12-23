import type ContactRequest from '#models/contact_request'
import {
  labelledApplicants,
  labelledContacts,
  labelsAt,
  labelsOf,
  labelsOn,
  type LabelFilter,
  type LabelTeam,
  type PutLabel,
} from '#services/label_service'

/** What the box with somebody's labels needs. Null where nobody can have one. */
export type LabelBox = { on: PutLabel[]; suggestions: string[] } | null

async function namesFor(team: LabelTeam) {
  const labels = await labelsOf(team)
  return labels.map(({ name }) => name)
}

export async function labelBoxFor(
  team: LabelTeam,
  { applicationId }: { applicationId: number }
): Promise<LabelBox> {
  const can = await labelledApplicants(team).where('applications.id', applicationId).first()
  if (!can) return null
  const labels = await labelsOn('application_id', [applicationId])
  return { on: labels.get(applicationId) ?? [], suggestions: await namesFor(team) }
}

/**
 * The boxes of the contacts on a page, by request. A request without one is
 * about somebody without a name, somebody who has an application instead, or
 * somebody the company does not find in the pool any more. The page does not say
 * which of them.
 */
export async function labelBoxesForContacts(
  team: LabelTeam,
  requests: ContactRequest[]
): Promise<Record<number, NonNullable<LabelBox>>> {
  const contacts = await labelledContacts(team)
    .whereIn(
      'contact_requests.id',
      requests.map(({ id }) => id)
    )
    .select('contact_requests.id')
  if (!contacts.length) return {}
  const ids = contacts.map(({ id }) => id)
  const labels = await labelsOn('contact_request_id', ids)
  const suggestions = await namesFor(team)
  return Object.fromEntries(ids.map((id) => [id, { on: labels.get(id) ?? [], suggestions }]))
}

/** For the list of applicants of an advert: what to filter by and what to put on. */
export async function labelsForList(team: LabelTeam, jobId: number, filter: LabelFilter) {
  const here = await labelsAt(team, jobId)
  // Nobody here has it, but it is what the address asks for.
  if (filter && filter !== 'gone' && !here.some(({ id }) => id === filter.id)) here.push(filter)
  return {
    filter: filter === 'gone' ? null : (filter?.id ?? null),
    gone: filter === 'gone',
    here,
    suggestions: await namesFor(team),
  }
}
