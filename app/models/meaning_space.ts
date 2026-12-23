import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LlmKind } from '#domain/llm'
import type { Scale } from '#domain/meaning'

/** The vectors of one model. Those of two spaces are never compared. */
export default class MeaningSpace extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare status: 'building' | 'active' | 'retired'

  /** Null for the canned answers, and when the connection was removed. */
  @column()
  declare connectionId: number | null

  @column()
  declare connectionName: string

  @column()
  declare kind: LlmKind

  @column()
  declare baseUrl: string

  @column()
  declare model: string

  @column()
  declare textVersion: number

  /** Null until the model has read the samples, like the four after it. */
  @column()
  declare dimensions: number | null

  @column()
  declare profileFloor: number | null

  @column()
  declare profileGood: number | null

  @column()
  declare searchFloor: number | null

  @column()
  declare searchGood: number | null

  /** Why the last try did not work, for admins. Nothing about anybody. */
  @column()
  declare problem: string | null

  @column.dateTime()
  declare problemAt: DateTime | null

  @column.dateTime()
  declare activatedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  /** For an advert next to a profile. */
  get profileScale(): Scale {
    return { floor: this.profileFloor!, good: this.profileGood! }
  }

  /** For the words of a search next to a profile. */
  get searchScale(): Scale {
    return { floor: this.searchFloor!, good: this.searchGood! }
  }
}
