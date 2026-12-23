import type { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Job from '#models/job'
import User from '#models/user'

/**
 * What somebody asked the team about an advert. Changed through
 * app/services/advert_question_service.ts only. The company never learns whose
 * it is: nothing of `asker` may get into a page, an email or a file for it.
 */
export default class AdvertQuestion extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column({ serializeAs: null })
  declare askerId: number

  /** Without the name, address and number of whoever asked, as far as we find them. */
  @column()
  declare question: string

  @column.dateTime()
  declare askedAt: DateTime

  @column()
  declare answer: string | null

  @column.dateTime()
  declare answeredAt: DateTime | null

  @column()
  declare answeredById: number | null

  /** What stands on the advert since. Null as well when it was taken off again. */
  @column()
  declare publishedAnswerId: number | null

  /** The team will not answer it. */
  @column.dateTime()
  declare setAsideAt: DateTime | null

  /** The advert closed first. */
  @column.dateTime()
  declare endedAt: DateTime | null

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>

  @belongsTo(() => User, { foreignKey: 'askerId' })
  declare asker: BelongsTo<typeof User>

  @belongsTo(() => User, { foreignKey: 'answeredById' })
  declare answeredBy: BelongsTo<typeof User>
}
