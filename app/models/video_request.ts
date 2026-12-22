import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import VideoAnswer from '#models/video_answer'
import type { VideoQuestion } from '#domain/video_answer'

/** Changed through app/services/video_answer_service.ts only. */
export default class VideoRequest extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  @column()
  declare invitedById: number | null

  @column()
  declare introduction: string | null

  // The driver would send a list as a PostgreSQL array.
  @column({ prepare: (value) => JSON.stringify(value) })
  declare questions: VideoQuestion[]

  @column.dateTime()
  declare expiresAt: DateTime

  /** The explanation agreed to before recording; see VIDEO_TERMS. */
  @column()
  declare termsVersion: number | null

  @column.dateTime()
  declare agreedAt: DateTime | null

  /** How often sending a recording was started. */
  @column()
  declare takes: number

  @column.dateTime()
  declare sentAt: DateTime | null

  @column.dateTime()
  declare deleteVideosAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @hasMany(() => VideoAnswer, {
    onQuery: (query) => query.orderBy('position', 'asc').orderBy('id', 'asc'),
  })
  declare answers: HasMany<typeof VideoAnswer>
}
