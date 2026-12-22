import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import CompanyMember from '#models/company_member'
import CompanyInvitation from '#models/company_invitation'
import { slugify } from '#domain/slug'

export default class Company extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare slug: string

  @column()
  declare website: string | null

  @column()
  declare location: string | null

  @column()
  declare about: string | null

  @column.dateTime()
  declare suspendedAt: DateTime | null

  @column()
  declare suspendedReason: string | null

  /** Belongs to whoever runs the board; at most one company does. */
  @column()
  declare isHouse: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => CompanyMember)
  declare members: HasMany<typeof CompanyMember>

  @hasMany(() => CompanyInvitation)
  declare invitations: HasMany<typeof CompanyInvitation>

  get isSuspended() {
    return this.suspendedAt !== null
  }

  /**
   * A free slug based on the name: "acme", then "acme-2", "acme-3".
   */
  static async uniqueSlug(name: string) {
    const base = slugify(name, 120)
    const taken = await Company.query()
      .where('slug', base)
      .orWhere('slug', 'like', `${base}-%`)
      .select('slug')
    const names = new Set(taken.map((row) => row.slug))
    if (!names.has(base)) return base
    let n = 2
    while (names.has(`${base}-${n}`)) n++
    return `${base}-${n}`
  }
}
