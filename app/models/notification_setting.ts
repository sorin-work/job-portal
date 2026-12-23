import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { Choices } from '#domain/notification_kinds'

/** How somebody wants to hear of what. No row: an email about everything. */
export default class NotificationSetting extends BaseModel {
  @column({ isPrimary: true })
  declare userId: number

  @column({ prepare: (value) => JSON.stringify(value) })
  declare choices: Choices

  @column()
  declare timeZone: string | null

  /** When the last summary was queued. */
  @column.dateTime()
  declare summaryAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
