import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { MoreTime } from '#domain/adjustments'

/**
 * More time in everything, until further notice. Only for the candidate:
 * nothing that a company, an admin or a model gets may read this.
 */
export default class TimeChoice extends BaseModel {
  @column({ isPrimary: true })
  declare userId: number

  @column({ serializeAs: null })
  declare moreTime: Exclude<MoreTime, 'none'>
}
