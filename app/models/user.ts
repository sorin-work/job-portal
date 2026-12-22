import { DateTime } from 'luxon'
import hash from '@adonisjs/core/services/hash'
import { compose } from '@adonisjs/core/helpers'
import {
  BaseModel,
  beforeSave,
  beforeUpdate,
  column,
  hasOne,
  manyToMany,
} from '@adonisjs/lucid/orm'
import type { HasOne, ManyToMany } from '@adonisjs/lucid/types/relations'
import Job from '#models/job'
import CompanyMember from '#models/company_member'
import CandidateProfile from '#models/candidate_profile'
import { markNameChanged } from '#services/identity/name_change'
import { withAuthFinder } from '@adonisjs/auth/mixins/lucid'

const AuthFinder = withAuthFinder(() => hash.use('scrypt'), {
  uids: ['email'],
  passwordColumnName: 'password',
})

export type UserRole = 'candidate' | 'employer' | 'admin'

export default class User extends compose(BaseModel, AuthFinder) {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare fullName: string

  @column()
  declare email: string

  @column({ serializeAs: null })
  declare password: string

  @column()
  declare role: UserRole

  @column.dateTime()
  declare emailVerifiedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @hasOne(() => CompanyMember)
  declare membership: HasOne<typeof CompanyMember>

  @hasOne(() => CandidateProfile)
  declare profile: HasOne<typeof CandidateProfile>

  @manyToMany(() => Job, {
    pivotTable: 'saved_jobs',
    pivotTimestamps: { createdAt: 'created_at', updatedAt: false },
  })
  declare savedJobs: ManyToMany<typeof Job>

  @beforeSave()
  static normaliseEmail(user: User) {
    if (user.$dirty.email) {
      user.email = user.email.trim().toLowerCase()
    }
  }

  /**
   * An identity check confirmed the old name, not the new one. Save inside
   * a transaction to keep the two in step.
   */
  @beforeUpdate()
  static async nameChanged(user: User) {
    if (user.$dirty.fullName !== undefined) {
      await markNameChanged(user.$trx, user.id, user.$original.fullName ?? '', user.fullName)
    }
  }

  get isCandidate() {
    return this.role === 'candidate'
  }

  get isEmployer() {
    return this.role === 'employer'
  }

  get isAdmin() {
    return this.role === 'admin'
  }

  get isVerified() {
    return this.emailVerifiedAt !== null
  }
}
