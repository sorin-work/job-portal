import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import InterviewFormCorrection from '#models/interview_form_correction'
import User from '#models/user'
import type { FormContent, KitTopic } from '#domain/interview_kit'

/**
 * What one colleague wrote about a conversation with an applicant. Read and
 * changed through app/services/interview_form_service.ts only: it knows who
 * may see it.
 */
export default class InterviewForm extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  @column()
  declare authorId: number | null

  /** The kit as it was when the form was begun. */
  @column({ prepare: (value) => JSON.stringify(value), serializeAs: null })
  declare topics: KitTopic[]

  @column({ prepare: (value) => JSON.stringify(value), serializeAs: null })
  declare content: FormContent

  @column()
  declare version: number

  /** The page that saved it last. */
  @column({ serializeAs: null })
  declare savedFrom: string | null

  /** Null is a draft, which nobody but its author learns about. */
  @column.dateTime()
  declare sentAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @belongsTo(() => User, { foreignKey: 'authorId' })
  declare author: BelongsTo<typeof User>

  @hasMany(() => InterviewFormCorrection, {
    foreignKey: 'formId',
    onQuery: (query) => query.orderBy('id', 'asc'),
  })
  declare corrections: HasMany<typeof InterviewFormCorrection>
}
