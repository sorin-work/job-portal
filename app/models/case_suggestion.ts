import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { TopicScore } from '#domain/scorecard'
import type { Unreadable } from '#domain/written_case'

/** What a model suggests about one answer, and how asking it went. */
export default class CaseSuggestion extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare attemptId: number

  /** In the order of the attempt's list. Null until there are some. */
  @column({ prepare: (value) => (value ? JSON.stringify(value) : null) })
  declare points: TopicScore[] | null

  /** The end of the attempt that the points are about. */
  @column.dateTime()
  declare aboutFinishedAt: DateTime | null

  @column.dateTime()
  declare suggestedAt: DateTime | null

  @column()
  declare connectionName: string | null

  @column()
  declare model: string | null

  /** The version of the instructions, see CASE_INSTRUCTIONS. */
  @column()
  declare instructions: number | null

  @column()
  declare round: number

  @column.dateTime()
  declare triesFor: DateTime | null

  @column()
  declare tries: number

  @column.dateTime()
  declare nextTryAt: DateTime | null

  @column()
  declare problem: string | null

  @column()
  declare unreadable: Unreadable | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
