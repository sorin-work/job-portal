import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { calendarDay } from '#models/calendar_day'

/** What an hour is worth from `startsOn` until the next one begins. */
export default class EngagementRate extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare engagementId: number

  @column(calendarDay)
  declare startsOn: string

  /** Hundredths of the engagement's currency. */
  @column()
  declare rate: number

  @column()
  declare createdById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
