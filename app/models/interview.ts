import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import InterviewMessage from '#models/interview_message'
import type { InterviewEnd, InterviewGuideCopy, InterviewStatus } from '#domain/interview'

export default class Interview extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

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
  declare secondsUsed: number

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

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @hasMany(() => InterviewMessage, { onQuery: (query) => query.orderBy('position', 'asc') })
  declare messages: HasMany<typeof InterviewMessage>
}
