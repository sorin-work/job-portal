import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from '#models/company'
import Job from '#models/job'
import type { ChatService } from '#domain/chat'
import type { ChosenEvent, WebhookOff } from '#domain/public_api'

/**
 * An address that hears about applications: a program of the company, or a
 * channel in a chat. See app/services/webhook_service.ts.
 */
export default class Webhook extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare service: 'program' | ChatService

  /** Only for a chat: the one advert it is about. Null for all that have none of their own. */
  @column()
  declare jobId: number | null

  /** For a chat only the server, because its address is a secret. */
  @column()
  declare url: string

  /** What it asked for. It hears of erased applications in any case. */
  @column()
  declare events: ChosenEvent[]

  /** Encrypted: what signs the messages to a program, and the whole address of a chat. */
  @column({ serializeAs: null })
  declare secret: string

  @column({ serializeAs: null })
  declare oldSecret: string | null

  @column.dateTime()
  declare oldSecretUntil: DateTime | null

  @column.dateTime()
  declare failingSince: DateTime | null

  @column.dateTime()
  declare heldUntil: DateTime | null

  /** Only for a chat: what comes up until then goes into one message. */
  @column.dateTime()
  declare groupedUntil: DateTime | null

  @column.dateTime()
  declare offAt: DateTime | null

  @column()
  declare offReason: WebhookOff | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>
}
