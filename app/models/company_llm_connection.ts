import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LlmPageKind } from '#domain/llm'

/** A company's own model. See app/services/llm/company_connection.ts. */
export default class CompanyLlmConnection extends BaseModel {
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true })
  declare companyId: number

  @column()
  declare kind: LlmPageKind

  @column()
  declare baseUrl: string

  @column()
  declare model: string

  /** Encrypted, like the key of the site's connections. */
  @column({ serializeAs: null })
  declare apiKey: string | null

  @column()
  declare timeoutSeconds: number

  @column()
  declare thinkingTokens: number

  /** Millionths of a dollar per million tokens; null when nobody said. */
  @column()
  declare inputPrice: number | null

  @column()
  declare outputPrice: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
