import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from '#models/project'
import SkillTest from '#models/skill_test'
import type { StepKind, TickedBy } from '#domain/project_start'

/** One thing that everybody with a place in a project does before the start. */
export default class ProjectStep extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare projectId: number

  @column()
  declare kind: StepKind

  @column()
  declare title: string

  /** Markdown for a text to read or to sign, plain words for the others. */
  @column()
  declare body: string | null

  @column()
  declare skillTestId: number | null

  /** Only of a "to do". */
  @column()
  declare tickedBy: TickedBy | null

  @column()
  declare position: number

  /** Goes up when the title or the text changes. */
  @column()
  declare revision: number

  /** The oldest revision that still counts for whoever read or signed it. */
  @column()
  declare validFrom: number

  @column.dateTime()
  declare askedAt: DateTime

  @column()
  declare createdById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project)
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => SkillTest)
  declare skillTest: BelongsTo<typeof SkillTest>
}
