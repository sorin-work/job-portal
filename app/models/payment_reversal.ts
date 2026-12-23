import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { moneyColumn } from '#models/money_column'
import type { ReversalState } from '#domain/ledger'

/** A refund or a dispute, as the provider last told of it. */
export default class PaymentReversal extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare paymentId: number

  @column()
  declare providerReversalId: string

  @column()
  declare kind: 'refund' | 'dispute'

  @column()
  declare state: ReversalState

  @column(moneyColumn)
  declare amount: number

  @column()
  declare undecided: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime
}
