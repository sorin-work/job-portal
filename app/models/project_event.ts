import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProjectPerson from '#models/project_person'
import User from '#models/user'
import type { PlaceStatus } from '#domain/projects'

/** `moved` is a change of the order; `deleted` an account that is gone. */
export type ProjectEventKind = PlaceStatus | 'moved' | 'deleted'

/** What happened to somebody in a project, when, and who did it. */
export default class ProjectEvent extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare projectId: number

  /** Null only for `deleted`. */
  @column()
  declare personId: number | null

  /** The member of the team; null for what the person or the clock did. */
  @column()
  declare actorId: number | null

  @column()
  declare kind: ProjectEventKind

  @column()
  declare fromPosition: number | null

  @column()
  declare toPosition: number | null

  @column()
  declare reason: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => ProjectPerson, { foreignKey: 'personId' })
  declare person: BelongsTo<typeof ProjectPerson>

  @belongsTo(() => User, { foreignKey: 'actorId' })
  declare actor: BelongsTo<typeof User>
}
