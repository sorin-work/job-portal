import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import type { OfferKind, OfferStatus, OfferTerms, WithdrawnBecause } from '#domain/offer'
import type { SalaryPeriod } from '#domain/job_options'

/** Changed through app/services/offer_service.ts only. */
export default class Offer extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  /** Counts what was sent to this applicant. Null for a draft. */
  @column()
  declare version: number | null

  @column()
  declare status: OfferStatus

  @column()
  declare role: string

  @column()
  declare kind: OfferKind

  /** Hundredths of the currency: 4250 is 42.50. */
  @column()
  declare payCents: number

  @column()
  declare payCurrency: string

  @column()
  declare payPeriod: SalaryPeriod

  /** Agreed hours of an employee, the most a contractor works. */
  @column({ consume: (value) => Number(value) })
  declare hoursPerWeek: number

  @column.date()
  declare startDate: DateTime

  @column.date()
  declare endDate: DateTime | null

  @column.date()
  declare validUntil: DateTime

  /** The text with its placeholders. What was sent is in `record`. */
  @column()
  declare body: string

  @column()
  declare createdById: number | null

  @column()
  declare sentById: number | null

  /** JSON of an OfferRecord, to the letter as it was hashed. */
  @column({ serializeAs: null })
  declare record: string | null

  @column()
  declare recordHash: string | null

  /** "typed", or the name of a signing provider. */
  @column()
  declare signing: string | null

  @column.dateTime()
  declare sentAt: DateTime | null

  @column.dateTime()
  declare expiresAt: DateTime | null

  @column.dateTime()
  declare remindedAt: DateTime | null

  @column.dateTime()
  declare acceptedAt: DateTime | null

  @column()
  declare signedName: string | null

  @column.dateTime()
  declare endedAt: DateTime | null

  @column()
  declare withdrawnBecause: WithdrawnBecause | null

  @column()
  declare declineReason: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  get terms(): OfferTerms {
    return {
      role: this.role,
      kind: this.kind,
      pay: { cents: this.payCents, currency: this.payCurrency, period: this.payPeriod },
      hoursPerWeek: this.hoursPerWeek,
      startDate: this.startDate.toISODate()!,
      endDate: this.endDate?.toISODate() ?? null,
      validUntil: this.validUntil.toISODate()!,
    }
  }
}
