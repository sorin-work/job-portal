import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import ProjectPerson from '#models/project_person'
import User from '#models/user'
import WorkPiece from '#models/work_piece'
import WorkReviewAnswer from '#models/work_review_answer'

/** One look at a drawn piece: open until `sentAt`. */
export default class WorkReview extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare pieceId: number

  /** The numbers count the first one; the second shows whether two agree. */
  @column()
  declare slot: 1 | 2

  /** A contractor of the project who reviews, or … */
  @column()
  declare reviewerPersonId: number | null

  /** … a colleague of the company. Never told to the author, neither of them. */
  @column()
  declare reviewerUserId: number | null

  @column.dateTime()
  declare announcedAt: DateTime | null

  @column.dateTime()
  declare sentAt: DateTime | null

  /** Of the criteria it was made with. Their words are on the answers. */
  @column()
  declare revision: number | null

  @column()
  declare inOrder: boolean | null

  @column.dateTime()
  declare toldAt: DateTime | null

  /** What the author says to it, once. */
  @column()
  declare reply: string | null

  @column.dateTime()
  declare repliedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => WorkPiece, { foreignKey: 'pieceId' })
  declare piece: BelongsTo<typeof WorkPiece>

  @belongsTo(() => ProjectPerson, { foreignKey: 'reviewerPersonId' })
  declare reviewerPerson: BelongsTo<typeof ProjectPerson>

  @belongsTo(() => User, { foreignKey: 'reviewerUserId' })
  declare reviewerUser: BelongsTo<typeof User>

  @hasMany(() => WorkReviewAnswer, {
    foreignKey: 'reviewId',
    onQuery: (query) => query.orderBy('position'),
  })
  declare answers: HasMany<typeof WorkReviewAnswer>
}
