import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

/** What a person of the team says about one point of an answer. */
export default class CaseLevel extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare attemptId: number

  /** Index into the points of the attempt's list. */
  @column()
  declare point: number

  /** Null is "not enough to say". */
  @column()
  declare level: number | null

  @column()
  declare reason: string | null

  @column()
  declare givenById: number | null

  @column.dateTime()
  declare givenAt: DateTime

  @belongsTo(() => User, { foreignKey: 'givenById' })
  declare givenBy: BelongsTo<typeof User>
}
