import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ProjectPerson from '#models/project_person'

/**
 * A text somebody signed for a project, written once and never changed. It
 * needs nothing else: the step, the place and the account may be gone.
 */
export default class ProjectAgreement extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare projectId: number

  /** Null when the step was taken off the list. */
  @column()
  declare stepId: number | null

  /** Null when the account was deleted. */
  @column()
  declare personId: number | null

  @column()
  declare revision: number

  /** An AgreementRecord as JSON, to the letter. */
  @column()
  declare record: string

  @column()
  declare recordHash: string

  @column()
  declare signedName: string

  @column.dateTime()
  declare signedAt: DateTime

  @column.dateTime()
  declare accountDeletedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => ProjectPerson, { foreignKey: 'personId' })
  declare person: BelongsTo<typeof ProjectPerson>
}
