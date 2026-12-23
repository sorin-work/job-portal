import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import Company from '#models/company'
import EngagementRate from '#models/engagement_rate'
import Timesheet from '#models/timesheet'
import User from '#models/user'
import { calendarDay } from '#models/calendar_day'
import { rateOn, type EngagementDates, type RateFrom } from '#domain/engagements'

/** Changed through app/services/engagement_service.ts only. */
export default class Engagement extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  /** Also where the name comes from: `application.candidateName`. */
  @column()
  declare applicationId: number

  /** Null once the contractor has deleted their account. */
  @column()
  declare contractorId: number | null

  /** The accepted offer it was made from. */
  @column()
  declare offerId: number | null

  @column()
  declare title: string

  @column()
  declare currency: string

  @column()
  declare weeklyLimitMinutes: number

  @column(calendarDay)
  declare startsOn: string

  /** The last day. */
  @column(calendarDay)
  declare endsOn: string | null

  @column({ serializeAs: null })
  declare timeZone: string

  @column({ ...calendarDay, serializeAs: null })
  declare remindedFor: string | null

  @column()
  declare createdById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @belongsTo(() => User, { foreignKey: 'contractorId' })
  declare contractor: BelongsTo<typeof User>

  @hasMany(() => EngagementRate, { onQuery: (query) => query.orderBy('starts_on', 'asc') })
  declare rates: HasMany<typeof EngagementRate>

  @hasMany(() => Timesheet)
  declare timesheets: HasMany<typeof Timesheet>

  get dates(): EngagementDates {
    return { startsOn: this.startsOn, endsOn: this.endsOn }
  }

  /** `rates` have to be loaded. */
  get ratesFrom(): RateFrom[] {
    return this.rates.map(({ startsOn, rate }) => ({ from: startsOn, rate }))
  }

  /** Hundredths of the currency, per hour. */
  rateOn(day: string) {
    return rateOn(this.ratesFrom, day)
  }
}
