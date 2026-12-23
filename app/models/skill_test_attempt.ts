import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import SkillTest from '#models/skill_test'
import type { DrawnQuestion, SkillTestAnswers, SkillTestStatus } from '#domain/skill_tests'

const json = (value: unknown) => (value ? JSON.stringify(value) : value)

/**
 * One try at a test, for the candidate only. What others may know of it
 * comes from shownTests in app/services/skill_test_service.ts.
 */
export default class SkillTestAttempt extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare skillTestId: number

  @column()
  declare status: SkillTestStatus

  @column.dateTime()
  declare startedAt: DateTime

  /** With more time and breaks in it. */
  @column.dateTime()
  declare endsAt: DateTime

  @column.dateTime()
  declare finishedAt: DateTime | null

  @column.dateTime({ serializeAs: null })
  declare breakUntil: DateTime | null

  @column({ serializeAs: null })
  declare breakSecondsUsed: number

  @column()
  declare questionIds: number[]

  /** With the right answers. Null once the attempt is over. */
  @column({ serializeAs: null, prepare: json })
  declare questions: DrawnQuestion[] | null

  @column({ serializeAs: null, prepare: json })
  declare answers: SkillTestAnswers | null

  @column()
  declare needed: number

  @column()
  declare correct: number | null

  @column.dateTime()
  declare validUntil: DateTime | null

  @column.dateTime()
  declare shownAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => SkillTest)
  declare test: BelongsTo<typeof SkillTest>
}
