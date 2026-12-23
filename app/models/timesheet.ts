import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany, scope } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Engagement from '#models/engagement'
import TimesheetDay from '#models/timesheet_day'
import User from '#models/user'
import { calendarDay } from '#models/calendar_day'
import type { TimesheetStatus } from '#domain/engagements'

/**
 * One week of an engagement, or a correction of one. Changed through
 * app/services/timesheet_service.ts only, and not at all once it is approved.
 */
export default class Timesheet extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare engagementId: number

  /** A Monday. */
  @column(calendarDay)
  declare weekStartsOn: string

  /** 0 for the week itself; a correction holds the difference to what is approved. */
  @column()
  declare correction: number

  @column()
  declare status: TimesheetStatus

  /** An approval names the version it is about. */
  @column()
  declare version: number

  /** The sum of the days; below zero for a correction that takes time away. */
  @column()
  declare minutes: number

  /** Hundredths of the engagement's currency, from the approval on. */
  @column()
  declare amount: number | null

  /** The limit at the time of the approval. */
  @column()
  declare weeklyLimitMinutes: number | null

  @column()
  declare correctionReason: string | null

  @column()
  declare returnReason: string | null

  @column.dateTime()
  declare submittedAt: DateTime | null

  @column.dateTime()
  declare announcedAt: DateTime | null

  @column.dateTime()
  declare approvedAt: DateTime | null

  @column()
  declare approvedById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Engagement)
  declare engagement: BelongsTo<typeof Engagement>

  @belongsTo(() => User, { foreignKey: 'approvedById' })
  declare approvedBy: BelongsTo<typeof User>

  @hasMany(() => TimesheetDay, { onQuery: (query) => query.orderBy('day', 'asc') })
  declare days: HasMany<typeof TimesheetDay>

  /** Locked: these hours, rates and amounts never change again. */
  static approved = scope((query) => query.where('timesheets.status', 'approved'))

  get isCorrection() {
    return this.correction > 0
  }
}
