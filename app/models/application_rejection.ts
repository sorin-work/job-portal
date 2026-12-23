import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ApplicationStatusChange from '#models/application_status_change'

/** What a company told an applicant with one rejection. Never changed afterwards. */
export default class ApplicationRejection extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  @column()
  declare statusChangeId: number

  /** A key of REJECTION_REASONS, read through `reasonText`. */
  @column()
  declare reason: string | null

  @column()
  declare message: string | null

  /**
   * Whether the text is the draft of a model to the letter. Null without a
   * text, and on rejections from before this was kept.
   */
  @column()
  declare isDraft: boolean | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => ApplicationStatusChange, { foreignKey: 'statusChangeId' })
  declare change: BelongsTo<typeof ApplicationStatusChange>
}
