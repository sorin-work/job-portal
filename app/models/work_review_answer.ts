import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { Answer } from '#domain/work_checks'

/** The answer to one criterion, with the criterion as it was worded then. */
export default class WorkReviewAnswer extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare reviewId: number

  @column()
  declare position: number

  @column()
  declare name: string

  @column()
  declare text: string

  @column()
  declare answer: Answer

  @column()
  declare remark: string | null
}
