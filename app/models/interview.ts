import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import InterviewMessage from '#models/interview_message'
import User from '#models/user'
import type { GeneralField } from '#domain/general_interview'
import type { PersonAnswer } from '#domain/adjustments'
import type { InterviewEnd, InterviewGuideCopy, InterviewStatus } from '#domain/interview'

export default class Interview extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  /** Null for a general interview, which has a candidate and a field instead. */
  @column()
  declare applicationId: number | null

  @column()
  declare candidateId: number | null

  @column()
  declare field: GeneralField | null

  /** The version of the field's guide that is in `guide`. */
  @column()
  declare guideVersion: number | null

  @column()
  declare invitedById: number | null

  @column()
  declare status: InterviewStatus

  @column()
  declare endReason: InterviewEnd | null

  /** The guide as it was when the interview started. */
  @column({ prepare: (value) => (value ? JSON.stringify(value) : null) })
  declare guide: InterviewGuideCopy | null

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare consentedAt: DateTime | null

  /** Which explanation they agreed to, see INTERVIEW_TERMS. */
  @column()
  declare termsVersion: number

  @column.dateTime()
  declare startedAt: DateTime | null

  /** Set exactly while the status is `finished`. */
  @column.dateTime()
  declare finishedAt: DateTime | null

  @column.dateTime()
  declare personRequestedAt: DateTime | null

  @column()
  declare personAnswer: PersonAnswer | null

  @column.dateTime()
  declare personAnsweredAt: DateTime | null

  @column.dateTime()
  declare personRemindedAt: DateTime | null

  @column()
  declare secondsUsed: number

  /**
   * The minutes of the running clock, fixed at the start. Null when it does
   * not run, and never for a company: more than the guide says tells it that
   * somebody asked for more.
   */
  @column({ serializeAs: null })
  declare minutesAllowed: number | null

  @column.dateTime()
  declare questionOpenedAt: DateTime | null

  @column({ serializeAs: null })
  declare turnToken: string | null

  @column.dateTime({ serializeAs: null })
  declare turnAliveAt: DateTime | null

  @column()
  declare turnsTried: number

  @column()
  declare badVerdicts: number

  @column()
  declare connectionName: string | null

  @column()
  declare model: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  /** Not there for a general interview: ask app/services/interview_subject.ts. */
  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @belongsTo(() => User, { foreignKey: 'candidateId' })
  declare candidate: BelongsTo<typeof User>

  @hasMany(() => InterviewMessage, { onQuery: (query) => query.orderBy('position', 'asc') })
  declare messages: HasMany<typeof InterviewMessage>
}
