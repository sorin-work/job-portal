import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Project from '#models/project'
import ProjectPerson from '#models/project_person'
import WorkReview from '#models/work_review'

/** A piece of work of somebody with a place. Goes with their account. */
export default class WorkPiece extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare projectId: number

  @column()
  declare personId: number

  /** What the company calls it. */
  @column()
  declare externalId: string

  @column()
  declare title: string

  /** Plain text. Null when there is only a link, and after `clearedAt`. */
  @column()
  declare text: string | null

  /** Never fetched by the app. */
  @column()
  declare url: string | null

  @column({ serializeAs: null })
  declare fingerprint: string

  @column()
  declare source: 'api' | 'file'

  @column({ serializeAs: null })
  declare lot: number

  @column({ serializeAs: null })
  declare drawn: boolean

  /** Whether two look at it, if it is drawn. */
  @column({ serializeAs: null })
  declare second: boolean

  @column.dateTime()
  declare clearedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => Project)
  declare project: BelongsTo<typeof Project>

  /** Whose work it is. */
  @belongsTo(() => ProjectPerson, { foreignKey: 'personId' })
  declare person: BelongsTo<typeof ProjectPerson>

  @hasMany(() => WorkReview, { foreignKey: 'pieceId' })
  declare reviews: HasMany<typeof WorkReview>
}
