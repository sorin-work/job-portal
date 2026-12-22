import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { VideoQuestion } from '#domain/video_answer'

export default class VideoQuestionSet extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare introduction: string | null

  // The driver would send a list as a PostgreSQL array.
  @column({ prepare: (value) => JSON.stringify(value) })
  declare questions: VideoQuestion[]

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
