import { BaseModel, column } from '@adonisjs/lucid/orm'
import { moneyColumn } from '#models/money_column'

export default class InvoiceLine extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare invoiceId: number

  @column()
  declare position: number

  /** Null for the fee of the site. */
  @column()
  declare timesheetId: number | null

  @column()
  declare description: string

  @column()
  declare minutes: number | null

  @column()
  declare rate: number | null

  @column(moneyColumn)
  declare amount: number
}
