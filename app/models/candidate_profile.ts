import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

export default class CandidateProfile extends BaseModel {
  @column({ isPrimary: true })
  declare userId: number

  @column()
  declare headline: string | null

  @column()
  declare location: string | null

  @column()
  declare phone: string | null

  @column()
  declare summary: string | null

  @column({ serializeAs: null })
  declare cvPath: string | null

  @column()
  declare cvName: string | null

  @column()
  declare cvSize: number | null

  @column.dateTime()
  declare cvUploadedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  static async forUser(user: User) {
    return (
      (await CandidateProfile.find(user.id)) ?? new CandidateProfile().merge({ userId: user.id })
    )
  }
}
