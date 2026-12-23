import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Project from '#models/project'
import type { Criterion } from '#domain/work_checks'

/** How the work of a project is checked. Without a row nothing comes in. */
export default class WorkCheck extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare projectId: number

  // The driver would send an array as a Postgres array, not as JSON.
  @column({ prepare: (value: Criterion[]) => JSON.stringify(value) })
  declare criteria: Criterion[]

  /** Goes up when the criteria change. */
  @column()
  declare revision: number

  /** Of the pieces that come in, how many percent are drawn. */
  @column()
  declare share: number

  /** Of those that are drawn, how many percent two people look at. */
  @column()
  declare secondShare: number

  /** Whoever knows it can work out what will be drawn. */
  @column({ serializeAs: null })
  declare seed: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project)
  declare project: BelongsTo<typeof Project>
}
