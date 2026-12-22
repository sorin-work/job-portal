import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/**
 * A company the candidate hides from (`hidden`), or one from their
 * experience that may see them all the same.
 */
export default class TalentCompanyChoice extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  /** As the candidate wrote it. */
  @column()
  declare name: string

  /** From companyKey, for comparing. */
  @column()
  declare key: string

  @column()
  declare hidden: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
