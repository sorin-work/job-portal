import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import LlmConnection from '#models/llm_connection'
import type { LlmPurpose } from '#domain/llm'

export default class LlmAssignment extends BaseModel {
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true })
  declare purpose: LlmPurpose

  /** Null is the connection from the environment. */
  @column()
  declare connectionId: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => LlmConnection, { foreignKey: 'connectionId' })
  declare connection: BelongsTo<typeof LlmConnection>
}
