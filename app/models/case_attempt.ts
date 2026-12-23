import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany, hasOne } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany, HasOne } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import CaseLevel from '#models/case_level'
import CaseSuggestion from '#models/case_suggestion'
import type { CaseCopy, CaseEnd, CaseStatus, WayAnswer } from '#domain/written_case'

export default class CaseAttempt extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  @column()
  declare invitedById: number | null

  @column()
  declare status: CaseStatus

  @column()
  declare endReason: CaseEnd | null

  /** The case as it was when it was started, with the list for the reader. */
  @column({
    prepare: (value) => (value ? JSON.stringify(value) : null),
    serializeAs: null,
  })
  declare task: CaseCopy | null

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare consentedAt: DateTime | null

  /** Which explanation they agreed to, see CASE_TERMS. */
  @column()
  declare termsVersion: number

  /** The page said that a model may suggest scores. Otherwise none ever does. */
  @column()
  declare toldOfModel: boolean

  @column.dateTime()
  declare startedAt: DateTime | null

  /** Set exactly while the status is `finished`. */
  @column.dateTime()
  declare finishedAt: DateTime | null

  @column.dateTime()
  declare declinedAt: DateTime | null

  @column({ serializeAs: null })
  declare secondsUsed: number

  /** As on an interview: fixed at the start, forgotten at the end, never for a company. */
  @column({ serializeAs: null })
  declare minutesAllowed: number | null

  @column.dateTime({ serializeAs: null })
  declare breakUntil: DateTime | null

  @column({ serializeAs: null })
  declare breakSecondsUsed: number

  /** Null while the clock stands still. */
  @column.dateTime({ serializeAs: null })
  declare clockStartedAt: DateTime | null

  /** The last text that arrived. */
  @column()
  declare answer: string | null

  @column.dateTime({ serializeAs: null })
  declare answerSavedAt: DateTime | null

  @column({ serializeAs: null })
  declare fileKey: string | null

  @column()
  declare fileName: string | null

  @column()
  declare fileSize: number | null

  @column()
  declare wayAnswer: WayAnswer | null

  @column.dateTime()
  declare wayAnsweredAt: DateTime | null

  @column.dateTime()
  declare wayRemindedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @hasOne(() => CaseSuggestion, { foreignKey: 'attemptId' })
  declare suggestion: HasOne<typeof CaseSuggestion>

  @hasMany(() => CaseLevel, { foreignKey: 'attemptId' })
  declare levels: HasMany<typeof CaseLevel>
}
