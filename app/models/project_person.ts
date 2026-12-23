import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Application from '#models/application'
import ContactRequest from '#models/contact_request'
import Project from '#models/project'
import ProjectEvent from '#models/project_event'
import User from '#models/user'
import { calendarDay } from '#services/calendar_day'
import { dayEndingAt, type PlaceStatus } from '#domain/projects'

/**
 * Somebody who was offered a place, whatever became of it. Holds no copy of
 * their name: that is on the application or the contact request.
 */
export default class ProjectPerson extends BaseModel {
  static table = 'project_people'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare projectId: number

  @column({ serializeAs: null })
  declare candidateId: number

  @column()
  declare applicationId: number | null

  @column()
  declare contactRequestId: number | null

  @column()
  declare status: PlaceStatus

  /** Null means with the project. */
  @column(calendarDay)
  declare startsOn: string | null

  @column.dateTime()
  declare expiresAt: DateTime | null

  @column()
  declare offers: number

  @column()
  declare unanswered: number

  @column()
  declare position: number | null

  @column()
  declare offeredById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Project)
  declare project: BelongsTo<typeof Project>

  @belongsTo(() => User, { foreignKey: 'candidateId' })
  declare candidate: BelongsTo<typeof User>

  @belongsTo(() => Application)
  declare application: BelongsTo<typeof Application>

  @belongsTo(() => ContactRequest)
  declare contactRequest: BelongsTo<typeof ContactRequest>

  @hasMany(() => ProjectEvent, {
    foreignKey: 'personId',
    onQuery: (query) => query.orderBy('id', 'asc'),
  })
  declare events: HasMany<typeof ProjectEvent>

  /**
   * The status now. The scheduler writes "ended" some time after the last
   * day; until then the date decides.
   */
  get statusNow(): PlaceStatus {
    const isOver = this.status === 'offered' && this.expiresAt! <= DateTime.now()
    return isOver ? 'ended' : this.status
  }

  /** The last day to answer. */
  get answerBy() {
    return this.expiresAt && dayEndingAt(this.expiresAt.toJSDate())
  }
}
