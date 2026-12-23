import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany, hasOne } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany, HasOne } from '@adonisjs/lucid/types/relations'
import Company from '#models/company'
import Engagement from '#models/engagement'
import InvoiceLine from '#models/invoice_line'
import InvoicePayment from '#models/invoice_payment'
import Payout from '#models/payout'
import User from '#models/user'
import { moneyColumn } from '#models/money_column'
import type { InvoiceStatus } from '#domain/invoices'

/**
 * An invoice, or a credit note that takes one back. Written by the services in
 * app/services/payments only. The database refuses any change to what is
 * printed on it.
 */
export default class Invoice extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare engagementId: number

  /** Null once the contractor has deleted their account. */
  @column()
  declare contractorId: number | null

  @column()
  declare issuedById: number | null

  /** Only pretended money is involved. */
  @column()
  declare test: boolean

  @column()
  declare number: number

  @column()
  declare label: string

  /** Set for a credit note. */
  @column()
  declare creditsId: number | null

  @column()
  declare creditReason: string | null

  @column()
  declare companyName: string

  @column()
  declare companyDetails: string

  @column()
  declare contractorName: string

  @column()
  declare contractorDetails: string

  @column()
  declare title: string

  @column()
  declare currency: string

  /** The contractor's share. This and the next two are below zero on a credit note. */
  @column(moneyColumn)
  declare subtotal: number

  @column(moneyColumn)
  declare fee: number

  @column(moneyColumn)
  declare total: number

  @column()
  declare feeBasisPoints: number

  @column.dateTime()
  declare issuedAt: DateTime

  @column()
  declare status: InvoiceStatus

  @column.dateTime()
  declare paidAt: DateTime | null

  @column()
  declare paidHow: 'provider' | 'outside' | null

  /** Something is wrong with the money, and an admin has to look at it. */
  @column.dateTime()
  declare heldAt: DateTime | null

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => Engagement)
  declare engagement: BelongsTo<typeof Engagement>

  @belongsTo(() => User, { foreignKey: 'contractorId' })
  declare contractor: BelongsTo<typeof User>

  /** The invoice a credit note is about, and the other way round. */
  @belongsTo(() => Invoice, { foreignKey: 'creditsId' })
  declare credits: BelongsTo<typeof Invoice>

  @hasOne(() => Invoice, { foreignKey: 'creditsId' })
  declare creditNote: HasOne<typeof Invoice>

  @hasMany(() => InvoiceLine, { onQuery: (query) => query.orderBy('position', 'asc') })
  declare lines: HasMany<typeof InvoiceLine>

  @hasMany(() => InvoicePayment, { onQuery: (query) => query.orderBy('id', 'asc') })
  declare payments: HasMany<typeof InvoicePayment>

  @hasMany(() => Payout, { onQuery: (query) => query.orderBy('id', 'asc') })
  declare payouts: HasMany<typeof Payout>

  get isCreditNote() {
    // Undefined on a row that was just created.
    return Boolean(this.creditsId)
  }

  get shares() {
    return { subtotal: this.subtotal, fee: this.fee }
  }
}
