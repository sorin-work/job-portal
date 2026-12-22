import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Company from '#models/company'
import Job from '#models/job'
import User from '#models/user'
import type { ContactStatus } from '#domain/contact_requests'

export default class ContactRequest extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare candidateId: number

  @column()
  declare companyId: number

  @column()
  declare jobId: number

  @column()
  declare requestedById: number | null

  @column()
  declare message: string

  @column()
  declare status: ContactStatus

  @column.dateTime()
  declare expiresAt: DateTime

  @column.dateTime()
  declare answeredAt: DateTime | null

  // Set when the candidate says yes, and never before.
  @column()
  declare sharedName: string | null

  @column()
  declare sharedEmail: string | null

  @column()
  declare sharedPhone: string | null

  @column({ serializeAs: null })
  declare sharedCvPath: string | null

  @column()
  declare sharedCvName: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => User, { foreignKey: 'candidateId' })
  declare candidate: BelongsTo<typeof User>

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>
}
