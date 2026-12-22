import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import SkillTestQuestion from '#models/skill_test_question'
import { neededRight } from '#domain/skill_tests'

/** The test of one skill. The slug is that of the skill's tag. */
export default class SkillTest extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string

  @column()
  declare slug: string

  @column()
  declare enabled: boolean

  @column()
  declare questionCount: number

  @column()
  declare minutes: number

  @column()
  declare passPercent: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasMany(() => SkillTestQuestion, { onQuery: (query) => query.orderBy('id') })
  declare questions: HasMany<typeof SkillTestQuestion>

  get needed() {
    return neededRight(this.questionCount, this.passPercent)
  }
}
