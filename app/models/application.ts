import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Job from '#models/job'
import User from '#models/user'
import ApplicationAnswer from '#models/application_answer'
import ApplicationStatusChange from '#models/application_status_change'
import ApplicationNote from '#models/application_note'
import ApplicationRating from '#models/application_rating'
import type { ProfileSnapshot } from '#domain/profile'
import type { SharedPreferences } from '#domain/availability'
import type { ApplicationSource } from '#domain/embedded_jobs'

export type ApplicationStatus =
  'new' | 'reviewing' | 'interview' | 'offer' | 'hired' | 'rejected' | 'withdrawn'

export default class Application extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare candidateId: number | null

  @column()
  declare candidateName: string

  @column()
  declare candidateEmail: string | null

  @column()
  declare candidatePhone: string | null

  @column()
  declare candidateHeadline: string | null

  /**
   * Skills, experience and education when applying. Null on applications
   * older than the column; read it through readSnapshot.
   */
  @column({
    serializeAs: null,
    prepare: (value: ProfileSnapshot | null | undefined) => (value ? JSON.stringify(value) : value),
  })
  declare profileSnapshot: ProfileSnapshot | null

  @column()
  declare coverLetter: string | null

  @column({ serializeAs: null })
  declare cvPath: string | null

  @column()
  declare cvName: string | null

  // Without a private minimum pay: that is dropped before saving.
  @column()
  declare preferences: SharedPreferences | null

  /**
   * Whether the form said that the company may fetch the application into a
   * system of its own. Without that the API leaves out who it is.
   */
  @column()
  declare fetchable: boolean

  /** Only what the candidate let the form say. Null when nothing is known. */
  @column()
  declare source: ApplicationSource | null

  @column()
  declare status: ApplicationStatus

  @column.dateTime()
  declare withdrawnAt: DateTime | null

  @column.dateTime()
  declare anonymisedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>

  @belongsTo(() => User, { foreignKey: 'candidateId' })
  declare candidate: BelongsTo<typeof User>

  @hasMany(() => ApplicationAnswer)
  declare answers: HasMany<typeof ApplicationAnswer>

  @hasMany(() => ApplicationStatusChange, {
    onQuery: (query) => query.orderBy('created_at', 'asc').orderBy('id', 'asc'),
  })
  declare history: HasMany<typeof ApplicationStatusChange>

  @hasMany(() => ApplicationNote, { onQuery: (query) => query.orderBy('created_at', 'desc') })
  declare notes: HasMany<typeof ApplicationNote>

  @hasMany(() => ApplicationRating)
  declare ratings: HasMany<typeof ApplicationRating>
}
