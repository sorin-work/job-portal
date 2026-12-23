import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import CaseDocument from '#models/case_document'
import Job from '#models/job'
import type { InterviewTopic } from '#domain/interview'

export default class WrittenCase extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare enabled: boolean

  @column()
  declare title: string

  /** Markdown, like the text of an advert. */
  @column()
  declare text: string

  @column()
  declare minutes: number

  // The driver would send a list as a PostgreSQL array.
  @column({ prepare: (value: unknown) => JSON.stringify(value), serializeAs: null })
  declare points: InterviewTopic[]

  /** Whether a model may suggest scores for answers of people who were told. */
  @column()
  declare suggestsScores: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>

  /** With those that were removed; see `documentsOf` in case_documents.ts. */
  @hasMany(() => CaseDocument, { foreignKey: 'caseId' })
  declare documents: HasMany<typeof CaseDocument>
}
