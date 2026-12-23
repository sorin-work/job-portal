import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Job from '#models/job'
import type { KitTopic } from '#domain/interview_kit'

/** What a person asks applicants of an advert about. */
export default class InterviewKit extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  // The driver would send a list as a PostgreSQL array.
  @column({ prepare: (value) => JSON.stringify(value) })
  declare topics: KitTopic[]

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>
}
