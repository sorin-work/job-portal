import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { MailName } from '#services/mail_queue'

/**
 * One piece of news for one person. Added and read through
 * app/services/notification_service.ts only.
 */
export default class Notification extends BaseModel {
  @column({ isPrimary: true, consume: Number })
  declare id: number

  @column()
  declare userId: number

  /** The company it is about the work for; null for news about oneself. */
  @column()
  declare companyId: number | null

  @column()
  declare mail: MailName

  /** What `toQueue()` of the email gave: ids. */
  @column({ prepare: (value) => JSON.stringify(value) })
  declare data: Record<string, unknown>

  @column()
  declare path: string

  @column()
  declare reference: string

  /** Waits for the daily summary. */
  @column()
  declare inSummary: boolean

  @column.dateTime()
  declare readAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
