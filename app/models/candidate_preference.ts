import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import type { PreferenceAnswers, WorkPermit } from '#domain/availability'
import type { EmploymentType, RemotePolicy, SalaryPeriod } from '#domain/job_options'

// The driver would send an array as a Postgres array, not as JSON.
const json = { prepare: (value: unknown) => JSON.stringify(value ?? []) }

/**
 * A candidate's work preferences. The pay columns are left out when the
 * model is serialised: what may be shown goes through the presenter.
 */
export default class CandidatePreference extends BaseModel {
  @column({ isPrimary: true })
  declare userId: number

  @column()
  declare openToWork: boolean

  @column.date()
  declare availableFrom: DateTime | null

  @column()
  declare hoursPerWeek: number | null

  @column({ serializeAs: null })
  declare minPay: number | null

  @column({ serializeAs: null })
  declare minPayCurrency: string | null

  @column({ serializeAs: null })
  declare minPayPeriod: SalaryPeriod | null

  @column({ serializeAs: null })
  declare shareMinPay: boolean

  @column(json)
  declare employmentTypes: EmploymentType[]

  @column(json)
  declare remotePolicies: RemotePolicy[]

  @column()
  declare timeZone: string | null

  @column(json)
  declare workPermits: WorkPermit[]

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  /** The candidate's own view of them, private pay included. */
  get answers(): PreferenceAnswers {
    return {
      availableFrom: this.availableFrom?.toISODate() ?? null,
      hoursPerWeek: this.hoursPerWeek,
      minPay:
        this.minPay !== null && this.minPayCurrency
          ? {
              amount: this.minPay,
              currency: this.minPayCurrency,
              period: this.minPayPeriod ?? 'year',
            }
          : null,
      shareMinPay: this.shareMinPay,
      employmentTypes: this.employmentTypes,
      remotePolicies: this.remotePolicies,
      timeZone: this.timeZone,
      workPermits: this.workPermits,
    }
  }
}
