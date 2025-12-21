import { DateTime } from 'luxon'
import { randomBytes } from 'node:crypto'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from '#models/company'
import User from '#models/user'
import { hashToken } from '#models/user_token'
import type { MemberRole } from '#models/company_member'

export default class CompanyInvitation extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare email: string

  @column()
  declare role: MemberRole

  @column({ serializeAs: null })
  declare tokenHash: string

  @column()
  declare invitedById: number | null

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare acceptedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => User, { foreignKey: 'invitedById' })
  declare invitedBy: BelongsTo<typeof User>

  static newToken() {
    const token = randomBytes(32).toString('base64url')
    return { token, tokenHash: hashToken(token) }
  }

  static async findOpen(token: string) {
    if (!token || token.length > 100) return null
    return CompanyInvitation.query()
      .where('token_hash', hashToken(token))
      .whereNull('accepted_at')
      .where('expires_at', '>', DateTime.now().toSQL()!)
      .preload('company')
      .first()
  }
}
