import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/**
 * That somebody read a text, that a "to do" is done, or that a step is not
 * needed from this person. No row means that nothing of it is so.
 */
export default class ProjectStepMark extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare stepId: number

  @column()
  declare personId: number

  @column()
  declare kind: 'read' | 'ticked' | 'waived'

  /** Of the text that was read. */
  @column()
  declare revision: number | null

  /** The member of the team; null for what the person did. */
  @column()
  declare byId: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
