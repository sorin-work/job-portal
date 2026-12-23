import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Offer from '#models/offer'

/** `late`: signed there after the offer had ended here, so it counts for nothing. */
export type OfferSigningStatus = 'pending' | 'signed' | 'refused' | 'late'

/** An offer at an outside signing provider. */
export default class OfferSigning extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare offerId: number

  @column()
  declare provider: string

  @column()
  declare reference: string

  @column()
  declare sessionId: string | null

  @column()
  declare status: OfferSigningStatus

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Offer)
  declare offer: BelongsTo<typeof Offer>
}
