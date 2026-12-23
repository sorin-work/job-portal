import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Chosen by the company to review: somebody with a place, or a colleague. */
export default class WorkReviewer extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare projectId: number

  @column()
  declare personId: number | null

  @column()
  declare userId: number | null
}
