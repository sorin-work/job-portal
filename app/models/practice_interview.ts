import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** That a candidate practised, and nothing about what was said. */
export default class PracticeInterview extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  /** Whether it is one of those the candidate has per month. */
  @column()
  declare counts: boolean

  /** How often it asked the models. */
  @column()
  declare requests: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
