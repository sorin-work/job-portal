import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Webhook from '#models/webhook'
import type { DeliveryError, DeliveryState, WebhookEvent } from '#domain/public_api'

/** One event for one address. */
export default class WebhookDelivery extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare webhookId: number

  @column()
  declare eventId: string

  @column()
  declare eventType: WebhookEvent

  /** Ids only. */
  @column()
  declare data: Record<string, number>

  @column()
  declare state: DeliveryState

  @column()
  declare attempts: number

  @column()
  declare responseStatus: number | null

  @column()
  declare error: DeliveryError | null

  @column()
  declare durationMs: number | null

  @column.dateTime()
  declare lastAttemptAt: DateTime | null

  @column.dateTime()
  declare deliveredAt: DateTime | null

  /** When it happened. */
  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => Webhook)
  declare webhook: BelongsTo<typeof Webhook>
}
