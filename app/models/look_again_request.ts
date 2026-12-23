import type { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Interview from '#models/interview'
import User from '#models/user'

/** Changed through app/services/look_again_service.ts only. */
export default class LookAgainRequest extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare interviewId: number

  @column()
  declare reason: string

  @column.dateTime()
  declare askedAt: DateTime

  @column.dateTime()
  declare dueAt: DateTime

  /** `scoredAt` of the scorecard when they asked. */
  @column.dateTime()
  declare aboutScoredAt: DateTime

  /** The scores that counted then, in the order of the topics. */
  @column({ prepare: (value) => JSON.stringify(value) })
  declare scoresBefore: Array<number | null>

  /** Ids of whoever had corrected a score or made the decision by then. */
  @column({ prepare: (value) => JSON.stringify(value) })
  declare judgedBy: number[]

  @column.dateTime()
  declare remindedAt: DateTime | null

  @column.dateTime()
  declare lateToldAt: DateTime | null

  /** Written by a person. No model is asked for it, not even for a draft. */
  @column()
  declare answer: string | null

  @column()
  declare changed: boolean | null

  @column.dateTime()
  declare answeredAt: DateTime | null

  @column()
  declare answeredById: number | null

  /** Whether they were one of `judgedBy`. */
  @column()
  declare answeredByJudge: boolean | null

  @belongsTo(() => Interview)
  declare interview: BelongsTo<typeof Interview>

  @belongsTo(() => User, { foreignKey: 'answeredById' })
  declare answeredBy: BelongsTo<typeof User>
}
