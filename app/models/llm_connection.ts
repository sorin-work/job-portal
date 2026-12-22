import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LlmPageKind } from '#domain/llm'

export default class LlmConnection extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare kind: LlmPageKind

  @column()
  declare baseUrl: string

  @column()
  declare model: string

  /** Encrypted. Read and written through app/services/llm/connections.ts. */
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
  /** Who reads aloud, by the name the server gives them. Null is the usual one. */
  @column()
  declare voice: string | null

  @column()
  declare enabled: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
