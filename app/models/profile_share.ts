import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import { readChoice, type ShareChoice } from '#domain/shared_profile'

/**
 * A link that shows a part of a candidate's profile to whoever has it. There is
 * no `updated_at` on purpose: it would say when somebody looked last.
 * Written by app/services/profile_sharing.ts only.
 */
export default class ProfileShare extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare name: string

  @column({ serializeAs: null })
  declare tokenHash: string | null

  @column({ serializeAs: null })
  declare tokenSealed: string | null

  @column({
    prepare: (value: ShareChoice) => JSON.stringify(value),
    consume: (value: unknown) => readChoice(value),
  })
  declare shows: ShareChoice

  @column()
  declare line: string | null

  @column.date()
  declare endsOn: DateTime

  @column.dateTime()
  declare endedAt: DateTime | null

  @column()
  declare visits: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>
}
