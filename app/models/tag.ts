import { BaseModel, column, manyToMany, scope } from '@adonisjs/lucid/orm'
import type { ManyToMany } from '@adonisjs/lucid/types/relations'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import { tagSlug } from '#domain/slug'

/**
 * Tags are shared by adverts and by the skills on candidates' profiles, so
 * a row here is not public by itself: it may be a skill somebody made up.
 * Anything that shows tags on their own goes through the `listed` scope.
 */
export default class Tag extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare slug: string

  @manyToMany(() => Job, { pivotTable: 'job_tags' })
  declare jobs: ManyToMany<typeof Job>

  /**
   * Tags of at least one advert that anyone can find.
   */
  static listed = scope((query) => {
    query.whereIn(
      'tags.id',
      Job.query()
        .withScopes((scopes) => scopes.listed())
        .join('job_tags', 'job_tags.job_id', 'jobs.id')
        .select('job_tags.tag_id')
    )
  })

  /**
   * Finds tags by slug and makes the missing ones, so "PostgreSQL" and
   * "postgresql" end up as one tag. The first advert's spelling wins: with
   * `forAdvert`, a tag that so far only stands on profiles takes the
   * employer's spelling, because from now on the public reads it.
   *
   * Existing rows are locked until the transaction ends, so a tag cannot be
   * cleaned up between finding it here and using it.
   */
  static async findOrCreateMany(
    names: string[],
    trx?: TransactionClientContract,
    options: { forAdvert?: boolean } = {}
  ) {
    const bySlug = new Map<string, string>()
    for (const name of names) {
      const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40)
      const slug = tagSlug(clean)
      if (clean && !bySlug.has(slug)) bySlug.set(slug, clean)
    }
    const name = options.forAdvert
      ? 'CASE WHEN EXISTS (SELECT 1 FROM job_tags WHERE tag_id = tags.id) THEN tags.name ELSE excluded.name END'
      : 'tags.name'
    // In the order of the slugs, so two transactions cannot wait for each
    // other's rows.
    for (const slug of [...bySlug.keys()].sort()) {
      await (trx ?? db).rawQuery(
        `INSERT INTO tags (name, slug) VALUES (?, ?) ON CONFLICT (slug) DO UPDATE SET name = ${name}`,
        [bySlug.get(slug)!, slug]
      )
    }
    const tags = await Tag.query({ client: trx }).whereIn('slug', [...bySlug.keys()])
    return [...bySlug.keys()].map((slug) => tags.find((tag) => tag.slug === slug)!)
  }

  /**
   * Deletes those of the given tags that no advert and no profile uses any
   * more. A skill is free text, so it must not outlive the profile it stood
   * on.
   */
  static async deleteUnused(ids: number[], trx: TransactionClientContract) {
    if (!ids.length) return
    // Waits for whoever is about to use one of them; the second query then
    // sees that use.
    await trx.from('tags').whereIn('id', ids).orderBy('slug').forUpdate().select('id')
    await trx
      .from('tags')
      .whereIn('id', ids)
      .whereNotExists((q) => q.from('job_tags').whereColumn('job_tags.tag_id', 'tags.id'))
      .whereNotExists((q) =>
        q.from('candidate_skills').whereColumn('candidate_skills.tag_id', 'tags.id')
      )
      .delete()
  }
}
