import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ScreeningQuestion from '#models/screening_question'

export default class ApplicationAnswer extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  @column()
  declare questionId: number

  @column()
  declare answer: string

  @belongsTo(() => ScreeningQuestion, { foreignKey: 'questionId' })
  declare question: BelongsTo<typeof ScreeningQuestion>
}
