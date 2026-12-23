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

  /** Who wrote a question. Null for answers, and for questions from before this was kept. */
  @column()
  declare connectionName: string | null

  @column()
  declare model: string | null

  /** Fingerprint of a text in llm_instructions. */
  @column()
  declare instructions: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
