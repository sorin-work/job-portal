import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Job from '#models/job'

export type QuestionKind = 'text' | 'yes_no'

export default class ScreeningQuestion extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare position: number

  @column()
  declare prompt: string

  @column()
  declare kind: QuestionKind

  @column()
  declare required: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>
}
