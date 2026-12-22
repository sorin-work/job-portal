import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import type { IdentityReason, IdentityStatus, NameMatch } from '#domain/identity'
import User from '#models/user'

/**
 * One check of a candidate's identity. Written by
 * app/services/identity/verification_service.ts only.
 */
export default class IdentityVerification extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare provider: string

  @column()
  declare reference: string

  @column({ serializeAs: null })
  declare providerSessionId: string | null

  @column()
  declare status: IdentityStatus

  @column()
  declare reason: IdentityReason | null

  @column()
  declare nameMatch: NameMatch | null

  @column.dateTime()
  declare verifiedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>
}
