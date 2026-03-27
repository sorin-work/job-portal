import { DateTime } from 'luxon'
import { randomBytes } from 'node:crypto'
import { BaseModel, beforeCreate, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import type { AlertFrequency } from '#domain/alerts'

export default class JobAlert extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare name: string

  @column()
  declare query: string

  @column()
  declare frequency: AlertFrequency

  @column({ serializeAs: null })
  declare unsubscribeToken: string

  @column.dateTime()
  declare lastSentAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @beforeCreate()
  static makeToken(alert: JobAlert) {
    alert.unsubscribeToken ??= randomBytes(24).toString('base64url')
  }
}
