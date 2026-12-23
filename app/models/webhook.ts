import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from '#models/company'
import type { ChosenEvent } from '#domain/public_api'

/** An address that hears about applications. See app/services/webhook_service.ts. */
export default class Webhook extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare url: string

  /** What it asked for. It hears of erased applications in any case. */
  @column()
  declare events: ChosenEvent[]

  /** Encrypted. */
  @column({ serializeAs: null })
  declare secret: string

  @column({ serializeAs: null })
  declare oldSecret: string | null

  @column.dateTime()
  declare oldSecretUntil: DateTime | null

  @column.dateTime()
  declare failingSince: DateTime | null

  @column.dateTime()
  declare heldUntil: DateTime | null

  @column.dateTime()
  declare offAt: DateTime | null

  @column()
  declare offReason: 'owner' | 'failing' | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>
}
