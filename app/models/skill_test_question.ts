import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { SkillQuestionOption } from '#domain/skill_tests'

/** Holds the right answers, so it is for admins and for drawing only. */
export default class SkillTestQuestion extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare skillTestId: number

  @column()
  declare prompt: string

  // The driver would send a list as a PostgreSQL array.
  @column({ serializeAs: null, prepare: (value) => JSON.stringify(value) })
  declare options: SkillQuestionOption[]

  /** Not drawn any more. Kept, because attempts remember their questions. */
  @column.dateTime()
  declare retiredAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
