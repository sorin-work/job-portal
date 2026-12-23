import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from '#models/company'
import type { SubscriptionStatus } from '#domain/plans'

/**
 * A company as a customer of the provider that sells the plans. Written by
 * app/services/billing/billing_service.ts only.
 */
export default class BillingAccount extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare provider: string

  @column()
  declare test: boolean

  /** The idempotency key of the customer. A new one after a customer is gone. */
  @column()
  declare reference: string

  @column({ serializeAs: null })
  declare customerId: string | null

  @column({ serializeAs: null })
  declare subscriptionId: string | null

  /** Null when there never was a subscription, or its customer is gone. */
  @column()
  declare status: SubscriptionStatus | null

  /** The key of the plan that is paid for, or was. */
  @column()
  declare plan: string | null

  @column({ serializeAs: null })
  declare price: string | null

  @column.dateTime()
  declare periodEndsAt: DateTime | null

  /** Set once somebody has cancelled the plan. */
  @column.dateTime()
  declare endsAt: DateTime | null

  @column.dateTime()
  declare unpaidSince: DateTime | null

  @column({ serializeAs: null })
  declare checkoutReference: string | null

  @column({ serializeAs: null })
  declare checkoutPrice: string | null

  @column({ serializeAs: null })
  declare checkoutId: string | null

  @column.dateTime()
  declare checkoutAt: DateTime | null

  @column.dateTime()
  declare closingAt: DateTime | null

  @column()
  declare syncCount: number

  /** When the provider was asked last, with or without an answer. */
  @column.dateTime()
  declare askedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>
}
