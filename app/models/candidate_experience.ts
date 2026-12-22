import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { ProfileSource } from '#domain/profile'

/**
 * A date column holding the first of a month, as "2021-03" in the app. The
 * driver reads dates as midnight local time, hence the local getters.
 */
const month = {
  prepare: (value: string | null | undefined) => (value ? `${value}-01` : value),
  consume: (value: Date | string | null) => {
    if (!(value instanceof Date)) return value?.slice(0, 7) ?? null
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
  },
}

export default class CandidateExperience extends BaseModel {
  static table = 'candidate_experiences'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare title: string

  @column()
  declare company: string

  @column()
  declare location: string | null

  @column(month)
  declare startMonth: string

  @column(month)
  declare endMonth: string | null

  @column()
  declare description: string | null

  @column()
  declare source: ProfileSource

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
