import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany, manyToMany, scope } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany, ManyToMany } from '@adonisjs/lucid/types/relations'
import ScreeningQuestion from '#models/screening_question'
import Company from '#models/company'
import User from '#models/user'
import Tag from '#models/tag'
import type {
  EmploymentType,
  JobStatus,
  RemotePolicy,
  SalaryPeriod,
  Seniority,
} from '#domain/job_options'
import { formatSalary } from '#domain/salary'
import type { JobSkill } from '#domain/matching'

export default class Job extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare createdById: number | null

  @column()
  declare title: string

  @column()
  declare slug: string

  @column()
  declare description: string

  @column({ serializeAs: null })
  declare descriptionHtml: string

  @column()
  declare location: string | null

  @column()
  declare remotePolicy: RemotePolicy

  @column()
  declare employmentType: EmploymentType

  @column()
  declare seniority: Seniority

  @column()
  declare salaryMin: number | null

  @column()
  declare salaryMax: number | null

  @column()
  declare salaryCurrency: string | null

  @column()
  declare salaryPeriod: SalaryPeriod | null

  @column({ serializeAs: null })
  declare tagsText: string

  @column()
  declare status: JobStatus

  @column()
  declare advertDays: number

  /** Applicants are invited to have their identity checked; never required. */
  @column()
  declare asksIdentity: boolean

  /** Whether a model answers questions about the advert before the team does. */
  @column()
  declare aiAnswers: boolean

  /** For whom the house company looks, "a logistics company in Rotterdam". */
  @column()
  declare client: string | null

  @column.dateTime()
  declare publishedAt: DateTime | null

  /** Stays when the advert is put back up, which sets publishedAt again. */
  @column.dateTime({ serializeAs: null })
  declare firstPublishedAt: DateTime | null

  @column.dateTime()
  declare expiresAt: DateTime | null

  @column.dateTime()
  declare closedAt: DateTime | null

  @column.dateTime()
  declare reminderSentAt: DateTime | null

  @column.dateTime()
  declare hiddenAt: DateTime | null

  @column()
  declare hiddenReason: string | null

  @column()
  declare hiddenById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>

  @belongsTo(() => User, { foreignKey: 'createdById' })
  declare createdBy: BelongsTo<typeof User>

  @manyToMany(() => Tag, { pivotTable: 'job_tags', pivotColumns: ['required', 'min_years'] })
  declare tags: ManyToMany<typeof Tag>

  @hasMany(() => ScreeningQuestion, { onQuery: (query) => query.orderBy('position', 'asc') })
  declare questions: HasMany<typeof ScreeningQuestion>

  /**
   * What anyone may see in search: published, not past its end date, not
   * hidden by a moderator, and from a company that is not suspended.
   */
  static listed = scope((query) => {
    query
      .where('jobs.status', 'published')
      .whereNull('jobs.hidden_at')
      .where('jobs.expires_at', '>', DateTime.now().toSQL()!)
      .whereExists((sub) => {
        sub
          .from('companies')
          .whereColumn('companies.id', 'jobs.company_id')
          .whereNull('companies.suspended_at')
      })
  })

  get isOpen() {
    return this.status === 'published' && this.expiresAt !== null && this.expiresAt > DateTime.now()
  }

  /**
   * The public address: "/jobs/42-senior-go-developer". The id makes it
   * unique, the words are for people and search engines.
   */
  get path() {
    return `/jobs/${this.id}-${this.slug}`
  }

  /**
   * The tags with what the advert asks of each, the required ones first.
   * Needs the tags loaded.
   */
  get skills(): JobSkill[] {
    return this.tags
      .map((tag) => ({
        slug: tag.slug,
        name: tag.name,
        required: tag.$extras.pivot_required as boolean,
        minYears: tag.$extras.pivot_min_years as number | null,
      }))
      .sort((a, b) => Number(b.required) - Number(a.required) || a.name.localeCompare(b.name))
  }

  get salaryText() {
    return formatSalary({
      min: this.salaryMin,
      max: this.salaryMax,
      currency: this.salaryCurrency,
      period: this.salaryPeriod,
    })
  }
}
