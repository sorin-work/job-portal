import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** What the author of a sent form says differently since. The form stays as it was sent. */
export default class InterviewFormCorrection extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare formId: number

  /** Index into the topics of the form. Null is the recommendation. */
  @column()
  declare topic: number | null

  /** A level, or a recommendation when there is no topic. */
  @column()
  declare value: string

  @column()
  declare reason: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
