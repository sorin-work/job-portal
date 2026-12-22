import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { ScoreVariant } from '#domain/score_check'
import type { TopicGap } from '#domain/scorecard'

/** The score of one topic of an invented interview in one variant. */
export default class ScoreCheckResult extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare scoreCheckId: number

  /** The `key` in app/domain/score_check_set.ts. */
  @column()
  declare transcript: string

  @column()
  declare variant: ScoreVariant

  @column()
  declare topic: number

  @column()
  declare score: number | null

  @column()
  declare gap: TopicGap | null

  @column()
  declare sameText: boolean
}
