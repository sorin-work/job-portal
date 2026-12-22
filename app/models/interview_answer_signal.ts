import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** How an answer was written. All but the time is what a browser claimed. */
export default class InterviewAnswerSignal extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  /** The answer, a message of the candidate. */
  @column()
  declare messageId: number

  @column()
  declare openSeconds: number | null

  @column()
  declare firstTextSeconds: number | null

  @column()
  declare pastedCharacters: number | null

  @column()
  declare timesAway: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
