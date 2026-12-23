import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Invoice from '#models/invoice'
import InvoicePayment from '#models/invoice_payment'
import { moneyColumn } from '#models/money_column'
import type { PayoutProblem, PayoutStatus } from '#domain/invoices'

/** The contractor's share. Written by app/services/payments/payout_service.ts only. */
export default class Payout extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare invoiceId: number

  @column()
  declare paymentId: number

  /** The idempotency key. A new one only when it is certain that nothing was sent. */
  @column()
  declare reference: string

  @column()
  declare status: PayoutStatus

  @column()
  declare problem: PayoutProblem | null

  @column({ serializeAs: null })
  declare accountId: string | null

  @column({ serializeAs: null })
  declare transferId: string | null

  @column(moneyColumn)
  declare amount: number

  @column()
  declare currency: string

  /** How much of it was taken back at the provider. */
  @column(moneyColumn)
  declare reversed: number

  @column.dateTime()
  declare askedAt: DateTime | null

  @column.dateTime()
  declare sentAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Invoice)
  declare invoice: BelongsTo<typeof Invoice>

  @belongsTo(() => InvoicePayment, { foreignKey: 'paymentId' })
  declare payment: BelongsTo<typeof InvoicePayment>
}
