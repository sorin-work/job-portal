import { BaseModel, column } from '@adonisjs/lucid/orm'
import { calendarDay } from '#models/calendar_day'

export default class TimesheetDay extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare timesheetId: number

  @column(calendarDay)
  declare day: string

  @column()
  declare minutes: number

  @column()
  declare note: string | null

  /** Hundredths per hour, from the approval on. */
  @column()
  declare rate: number | null
}
