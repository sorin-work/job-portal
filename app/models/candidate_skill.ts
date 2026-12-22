import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Tag from '#models/tag'
import type { ProfileSource, SkillLevel } from '#domain/profile'

export default class CandidateSkill extends BaseModel {
  static table = 'candidate_skills'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare tagId: number

  @column()
  declare name: string

  @column()
  declare level: SkillLevel | null

  @column()
  declare years: number | null

  @column()
  declare source: ProfileSource

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Tag)
  declare tag: BelongsTo<typeof Tag>
}
