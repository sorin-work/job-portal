import type { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { Source } from '#domain/advert_questions'

/** What a model answered to a question about an advert. The question is only a hash. */
export default class MachineAnswer extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare questionHash: string

  @column()
  declare textsHash: string

  @column()
  declare source: Source | null

  @column()
  declare quote: string | null

  @column()
  declare answer: string | null

  @column()
  declare model: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
