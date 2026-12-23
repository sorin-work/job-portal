import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** One request to a model. Nothing in it says what was asked or about whom. */
export default class LlmCall extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare purpose: string

  @column()
  declare companyId: number | null

  @column()
  declare ownConnection: boolean

  @column()
  declare connectionId: number | null

  @column()
  declare connectionName: string

  @column()
  declare model: string

  /** Fingerprint of a text in llm_instructions. Null for sound, vectors and older calls. */
  @column()
  declare instructions: string | null

  @column()
  declare inputTokens: number | null

  @column()
  declare outputTokens: number | null

  @column()
  declare durationMs: number

  @column()
  declare outcome: string

  /** Billionths of a dollar. PostgreSQL sends a bigint as text. */
  @column({ consume: (value) => (value === null ? null : Number(value)) })
  declare cost: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
