import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Interview from '#models/interview'
import InterviewScoreCorrection from '#models/interview_score_correction'
import User from '#models/user'
import type { EarlierScores, TopicScore } from '#domain/scorecard'

export default class InterviewScorecard extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare interviewId: number

  /** Null until the first card is made. */
  @column({ prepare: (value) => (value ? JSON.stringify(value) : null) })
  declare topics: TopicScore[] | null

  /** The end of the interview that the topics are about. */
  @column.dateTime()
  declare interviewFinishedAt: DateTime | null

  @column.dateTime()
  declare scoredAt: DateTime | null

  @column()
  declare connectionName: string | null

  @column()
  declare model: string | null

  /** Fingerprint of a text in llm_instructions. Null on cards from before this was kept. */
  @column()
  declare instructions: string | null

  /** What a later scoring replaced, the oldest first. For the auditor's file only. */
  @column({ prepare: (value) => JSON.stringify(value ?? []) })
  declare earlier: EarlierScores[]

  @column({ serializeAs: null })
  declare runToken: string | null

  @column.dateTime({ serializeAs: null })
  declare runAliveAt: DateTime | null

  @column()
  declare tries: number

  @column.dateTime()
  declare triesFor: DateTime | null

  @column.dateTime()
  declare nextTryAt: DateTime | null

  @column()
  declare problem: string | null

  /**
   * Since when the candidate may read it although nothing is decided. From
   * then on no model scores this end of the interview again.
   */
  @column.dateTime()
  declare releasedAt: DateTime | null

  /** Null as well when the candidate's request did it, see look_again_service.ts. */
  @column()
  declare releasedById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Interview)
  declare interview: BelongsTo<typeof Interview>

  @belongsTo(() => User, { foreignKey: 'releasedById' })
  declare releasedBy: BelongsTo<typeof User>

  @hasMany(() => InterviewScoreCorrection, { foreignKey: 'scorecardId' })
  declare corrections: HasMany<typeof InterviewScoreCorrection>
}
