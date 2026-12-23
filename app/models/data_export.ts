import type { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

/**
 * The archive somebody has asked for, one per account at most: another one
 * takes its place. Changed through app/services/data_export/service.ts only.
 */
export default class DataExport extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare status: 'waiting' | 'ready' | 'failed'

  /** Set exactly while it is ready, like the three below. */
  @column()
  declare fileKey: string | null

  /** In bytes. A bigint, which arrives as text. */
  @column({ consume: (value) => (value === null ? null : Number(value)) })
  declare size: number | null

  @column.dateTime()
  declare askedAt: DateTime

  @column.dateTime()
  declare readyAt: DateTime | null

  /** From then on it cannot be downloaded, and the scheduler deletes it. */
  @column.dateTime()
  declare expiresAt: DateTime | null

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>
}
