import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import type { AccountStatus } from '#domain/invoices'

/** A contractor's account at the provider, which knows their bank; we do not. */
export default class PayoutAccount extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare provider: string

  @column()
  declare test: boolean

  @column()
  declare reference: string

  @column()
  declare country: string

  @column({ serializeAs: null })
  declare accountId: string | null

  @column()
  declare status: AccountStatus

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>
}
