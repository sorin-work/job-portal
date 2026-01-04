import { BaseModel, column, manyToMany } from '@adonisjs/lucid/orm'
import type { ManyToMany } from '@adonisjs/lucid/types/relations'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Job from '#models/job'
import { slugify } from '#domain/slug'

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
   * Tags are shared between companies, so "PostgreSQL" and "postgresql" end
   * up as one tag. The first spelling wins.
   */
  static async findOrCreateMany(names: string[], trx?: TransactionClientContract) {
    const bySlug = new Map<string, string>()
    for (const name of names) {
      const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40)
      const slug = slugify(clean, 40)
      if (clean && !bySlug.has(slug)) bySlug.set(slug, clean)
    }
    const tags: Tag[] = []
    for (const [slug, name] of bySlug) {
      tags.push(await Tag.firstOrCreate({ slug }, { slug, name }, { client: trx }))
    }
    return tags
  }
}
