import Tag from '#models/tag'

/**
 * The tags most used by open adverts, the most used first. The only list of
 * tags to show to anybody: the table also holds skills from profiles.
 */
export async function listedTags(limit: number) {
  return Tag.query()
    .withScopes((scopes) => scopes.listed())
    .withCount('jobs', (q) => q.withScopes((scopes) => scopes.listed()).as('total'))
    .orderBy('total', 'desc')
    .orderBy('name')
    .limit(limit)
}
