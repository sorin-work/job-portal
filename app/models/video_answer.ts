import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import VideoRequest from '#models/video_request'
import type { VideoContainer } from '#domain/video_answer'

/** An answer, or a recording on its way. See the migration for which is which. */
export default class VideoAnswer extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare videoRequestId: number

  /** Of the question it answers. */
  @column()
  declare position: number

  /** Written instead of recorded. */
  @column()
  declare body: string | null

  @column({ serializeAs: null })
  declare fileKey: string | null

  @column()
  declare container: VideoContainer | null

  /** What the browser said it will send, and what has arrived so far. */
  @column()
  declare size: number | null

  @column()
  declare received: number

  @column()
  declare seconds: number | null

  @column.dateTime()
  declare finishedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => VideoRequest)
  declare request: BelongsTo<typeof VideoRequest>
}
