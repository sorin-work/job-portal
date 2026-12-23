import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** A time on offer. */
export default class TalkSlot extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare talkId: number

  @column.dateTime()
  declare startsAt: DateTime

  @column.dateTime()
  declare endsAt: DateTime
}
