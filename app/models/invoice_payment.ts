import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Invoice from '#models/invoice'
import PaymentReversal from '#models/payment_reversal'
import { moneyColumn } from '#models/money_column'
import type { PaymentStatus } from '#domain/invoices'

/**
 * One attempt of a company to pay an invoice through the provider. Written by
 * app/services/payments/payment_service.ts only.
 */
export default class InvoicePayment extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare invoiceId: number

  @column()
  declare startedById: number | null

  @column()
  declare provider: string

  @column()
  declare test: boolean

  /** The idempotency key. Stored before the provider hears of the payment. */
  @column()
  declare reference: string

  @column({ serializeAs: null })
  declare sessionId: string | null

  @column({ serializeAs: null })
  declare providerPaymentId: string | null

  /** What a transfer to the contractor is taken from. */
  @column({ serializeAs: null })
  declare sourceId: string | null

  @column()
  declare status: PaymentStatus

  @column(moneyColumn)
  declare amount: number

  @column()
  declare currency: string

  /** What really came, by the provider's word. */
  @column(moneyColumn)
  declare received: number | null

  @column()
  declare receivedCurrency: string | null

  /** Whether it settled the invoice; false for a wrong sum or a second payment. */
  @column()
  declare matched: boolean | null

  @column()
  declare syncCount: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Invoice)
  declare invoice: BelongsTo<typeof Invoice>

  @hasMany(() => PaymentReversal, {
    foreignKey: 'paymentId',
    onQuery: (query) => query.orderBy('id', 'asc'),
  })
  declare reversals: HasMany<typeof PaymentReversal>
}
