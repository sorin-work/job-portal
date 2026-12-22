import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Interview from '#models/interview'
import type { MediaContainer } from '#domain/media_file'

/** A spoken answer. Changed through app/services/recording_service.ts only. */
export default class InterviewRecording extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare interviewId: number

  /** Of the question it answers. */
  @column()
  declare position: number

  /** Null once the sound is deleted. */
  @column({ serializeAs: null })
  declare fileKey: string | null

  @column()
  declare container: MediaContainer

  @column()
  declare size: number

  @column()
  declare seconds: number

  /** The candidate agreed that the sound stays and the team may hear it. */
  @column()
  declare keep: boolean

  /** For the candidate only, and gone once the answer is sent. */
  @column({ serializeAs: null })
  declare transcript: string | null

  @column.dateTime()
  declare transcribedAt: DateTime | null

  @column()
  declare tries: number

  @column()
  declare problem: string | null

  @column({ serializeAs: null })
  declare runToken: string | null

  @column.dateTime({ serializeAs: null })
  declare runAliveAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Interview)
  declare interview: BelongsTo<typeof Interview>
}
