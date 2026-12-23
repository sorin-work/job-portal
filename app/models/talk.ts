import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany, manyToMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany, ManyToMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import TalkSlot from '#models/talk_slot'
import User from '#models/user'
import type { TalkEnd, TalkPlace, TalkStatus } from '#domain/talk'

/** Changed through app/services/talk_service.ts only. */
export default class Talk extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare applicationId: number

  @column()
  declare status: TalkStatus

  @column()
  declare cancelledBy: TalkEnd | null

  /** The booked time. Stays when the talk is cancelled, to say which one it was. */
  @column()
  declare slotId: number | null

  @column()
  declare minutes: number

  @column()
  declare placeKind: TalkPlace

  @column()
  declare place: string

  @column()
  declare message: string | null

  @column()
  declare uid: string

  /** How often the entry in the calendars has changed. */
  @column()
  declare revision: number

  @column.dateTime()
  declare revisedAt: DateTime | null

  @column()
  declare teamZone: string

  @column()
  declare candidateZone: string | null

  @column()
  declare candidateNote: string | null

  /** When the candidate said that no time fits. */
  @column.dateTime()
  declare askedAt: DateTime | null

  @column.dateTime()
  declare remindedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @hasMany(() => TalkSlot, { onQuery: (query) => query.orderBy('starts_at', 'asc') })
  declare slots: HasMany<typeof TalkSlot>

  @manyToMany(() => User, {
    pivotTable: 'talk_people',
    onQuery: (query) => query.orderBy('users.id', 'asc'),
  })
  declare people: ManyToMany<typeof User>

  /** The booked time, once the times are loaded. */
  get booked(): TalkSlot | null {
    return this.slots.find((slot) => slot.id === this.slotId) ?? null
  }
}
