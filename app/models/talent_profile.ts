import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'
import { BaseModel, beforeCreate, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

/**
 * A candidate's settings for the talent pool. Rows are private: companies
 * get what publicCandidate makes of them, through the queries in
 * app/services/talent_service.ts.
 */
export default class TalentProfile extends BaseModel {
  @column({ isPrimary: true })
  declare userId: number

  @column()
  declare publicId: string

  /** Null while the switch is off. */
  @column.dateTime()
  declare visibleSince: DateTime | null

  @column()
  declare country: string | null

  @column()
  declare showEmployers: boolean

  /** Whether companies see that there is a valid general interview. */
  @column()
  declare showInterviews: boolean

  @column({ serializeAs: null })
  declare hiddenKeys: string[]

  @column({ serializeAs: null })
  declare withheldTagIds: number[]

  @column({ serializeAs: null })
  declare searchText: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @beforeCreate()
  static makePublicId(profile: TalentProfile) {
    profile.publicId ??= randomUUID()
  }
}
