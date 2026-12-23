import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** The referral reward of an advert as it is now. */
export default class ReferralOffer extends BaseModel {
  @column({ isPrimary: true })
  declare jobId: number

  /** In whole units of the currency, like salaries. */
  @column()
  declare amount: number

  @column()
  declare currency: string

  /** How long the person has to stay for the reward to be due. */
  @column()
  declare stayDays: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}
