/**
 * Splits the "42-senior-go-developer" part of a job address into the id and
 * the slug. The id alone is enough to find the advert; a wrong or missing
 * slug is redirected to the right address.
 */
export function parseJobRef(ref: string): { id: number; slug: string } | null {
  const match = /^(\d{1,10})(?:-([a-z0-9-]*))?$/.exec(ref)
  if (!match) return null
  const id = Number(match[1])
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) return null
  return { id, slug: match[2] ?? '' }
}
