import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProjectPerson from '#models/project_person'
import ProjectStep from '#models/project_step'
import type { DocumentStatus, DocumentType } from '#domain/project_start'

/** A file somebody handed in for a step. The row can outlive the file. */
export default class ProjectDocument extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare stepId: number

  @column()
  declare personId: number

  @column()
  declare status: DocumentStatus

  @column()
  declare name: string

  @column()
  declare type: DocumentType

  @column()
  declare size: number

  /** Null once the file is deleted. Never leaves the server. */
  @column({ serializeAs: null })
  declare fileKey: string | null

  /** Why it was refused; the person reads it. */
  @column()
  declare reason: string | null

  @column()
  declare checkedById: number | null

  @column.dateTime()
  declare checkedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => ProjectStep, { foreignKey: 'stepId' })
  declare step: BelongsTo<typeof ProjectStep>

  @belongsTo(() => ProjectPerson, { foreignKey: 'personId' })
  declare person: BelongsTo<typeof ProjectPerson>
}
