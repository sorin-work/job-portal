import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/**
 * A link on a candidate's profile. With `githubId` it leads to a GitHub
 * account that the candidate signed in to at `confirmedAt`.
 */
export default class CandidateLink extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare url: string

  // A bigint, which the driver hands out as text.
  @column({ consume: (value) => (value === null ? null : Number(value)), serializeAs: null })
  declare githubId: number | null

  @column.dateTime()
  declare confirmedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
