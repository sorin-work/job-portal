import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import ReferralLink from '#models/referral_link'
import User from '#models/user'
import type { ReferralStatus } from '#domain/referrals'

export default class Referral extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  /** Null when the account that made the link is deleted. */
  @column()
  declare linkId: number | null

  /** Null when the applicant deleted their account and was not hired. */
  @column()
  declare applicationId: number | null

  // What was promised when the person applied, whatever the advert says now.
  @column()
  declare amount: number

  @column()
  declare currency: string

  @column()
  declare stayDays: number

  @column()
  declare status: ReferralStatus

  @column.dateTime()
  declare hiredAt: DateTime | null

  /** From when on the company can say that the person is still there. */
  @column.dateTime()
  declare confirmFrom: DateTime | null

  /** When the team got the one email that asks. */
  @column.dateTime()
  declare askedAt: DateTime | null

  @column.dateTime()
  declare answeredAt: DateTime | null

  @column()
  declare answeredById: number | null

  @column.dateTime()
  declare paidAt: DateTime | null

  @column()
  declare paidById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => ReferralLink, { foreignKey: 'linkId' })
  declare link: BelongsTo<typeof ReferralLink>

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @belongsTo(() => User, { foreignKey: 'answeredById' })
  declare answeredBy: BelongsTo<typeof User>

  @belongsTo(() => User, { foreignKey: 'paidById' })
  declare paidBy: BelongsTo<typeof User>
}
