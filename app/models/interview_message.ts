import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

export default class InterviewMessage extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare interviewId: number

  @column()
  declare position: number

  @column()
  declare role: 'interviewer' | 'candidate'

  /** Index into the topics of the interview's guide. An answer has its question's. */
  @column()
  declare topic: number

  @column()
  declare followUp: boolean

  @column()
  declare body: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
