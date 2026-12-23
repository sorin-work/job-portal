import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import ScoreCheckResult from '#models/score_check_result'

/** A run of the invented interviews through the scoring model. */
export default class ScoreCheck extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare setVersion: number

  @column()
  declare promptHash: string

  @column()
  declare connectionName: string

  @column()
  declare model: string

  /** Fingerprint of a text in llm_instructions, once the first answer was there. */
  @column()
  declare instructions: string | null

  /** Whether names were taken out first, as for real interviews. */
  @column()
  declare redacted: boolean

  /** How many of the set, from the first one on. */
  @column()
  declare transcripts: number

  /** How many results it has when it is finished. */
  @column()
  declare questions: number

  @column()
  declare problem: string | null

  @column.dateTime()
  declare finishedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => ScoreCheckResult)
  declare results: HasMany<typeof ScoreCheckResult>
}
