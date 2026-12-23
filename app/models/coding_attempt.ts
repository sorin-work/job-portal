import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import CodingRun from '#models/coding_run'
import type { AttemptEnd, AttemptStatus, CodeLanguage, ExerciseCopy } from '#domain/coding'

export default class CodingAttempt extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  @column()
  declare invitedById: number | null

  @column()
  declare status: AttemptStatus

  @column()
  declare endReason: AttemptEnd | null

  /** The exercise as it was when it was started, with its hidden tests. */
  @column({
    prepare: (value) => (value ? JSON.stringify(value) : null),
    serializeAs: null,
  })
  declare exercise: ExerciseCopy | null

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare consentedAt: DateTime | null

  /** Which explanation they agreed to, see EXERCISE_TERMS. */
  @column()
  declare termsVersion: number

  @column.dateTime()
  declare startedAt: DateTime | null

  /** Set exactly while the status is `finished`. */
  @column.dateTime()
  declare finishedAt: DateTime | null

  @column.dateTime()
  declare declinedAt: DateTime | null

  @column()
  declare secondsUsed: number

  /** As on an interview: fixed at the start, forgotten at the end, never for a company. */
  @column({ serializeAs: null })
  declare minutesAllowed: number | null

  @column.dateTime({ serializeAs: null })
  declare breakUntil: DateTime | null

  @column({ serializeAs: null })
  declare breakSecondsUsed: number

  /** Null while the clock stands still. */
  @column.dateTime()
  declare clockStartedAt: DateTime | null

  @column()
  declare runsUsed: number

  @column()
  declare language: CodeLanguage | null

  @column()
  declare code: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @hasMany(() => CodingRun, { foreignKey: 'attemptId' })
  declare runs: HasMany<typeof CodingRun>
}
