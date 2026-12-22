import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

export default class InterviewScoreCorrection extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare scorecardId: number

  /** Whose correction it is. No other company may see it. */
  @column()
  declare companyId: number

  /** Index into the topics of the interview's guide. */
  @column()
  declare topic: number

  /** Null is "not enough to say". */
  @column()
  declare score: number | null

  @column()
  declare reason: string | null

  @column()
  declare correctedById: number | null

  @column.dateTime()
  declare correctedAt: DateTime

  @belongsTo(() => User, { foreignKey: 'correctedById' })
  declare correctedBy: BelongsTo<typeof User>
}
