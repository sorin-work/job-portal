import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { ProfileSource } from '#domain/profile'

export default class CandidateEducation extends BaseModel {
  static table = 'candidate_educations'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare school: string

  @column()
  declare degree: string | null

  @column()
  declare field: string | null

  @column()
  declare startYear: number | null

  @column()
  declare endYear: number | null

  @column()
  declare source: ProfileSource

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
