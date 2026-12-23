import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany, manyToMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany, ManyToMany } from '@adonisjs/lucid/types/relations'
import Company from '#models/company'
import Job from '#models/job'
import ProjectPerson from '#models/project_person'
import { calendarDay } from '#services/calendar_day'
import { projectState, type Period } from '#domain/projects'
import type { JobSkill } from '#domain/matching'

export default class Project extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare companyId: number

  @column()
  declare createdById: number | null

  @column()
  declare title: string

  /** Plain text. */
  @column()
  declare description: string

  /** For whom the house company looks, null for every other company. */
  @column()
  declare client: string | null

  @column()
  declare places: number

  @column(calendarDay)
  declare startsOn: string

  @column(calendarDay)
  declare endsOn: string | null

  // The driver would send an array as a Postgres array, not as JSON.
  @column({ prepare: (value: JobSkill[]) => JSON.stringify(value) })
  declare skills: JobSkill[]

  /** Goes up when the title, the text or the dates change. */
  @column()
  declare revision: number

  @column.dateTime()
  declare closedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Company)
  declare company: BelongsTo<typeof Company>

  /** The adverts whose applicants can be offered a place. */
  @manyToMany(() => Job, { pivotTable: 'project_adverts' })
  declare adverts: ManyToMany<typeof Job>

  @hasMany(() => ProjectPerson)
  declare people: HasMany<typeof ProjectPerson>

  get period(): Period {
    return { startsOn: this.startsOn, endsOn: this.endsOn }
  }

  get state() {
    return projectState({ closed: this.closedAt !== null, endsOn: this.endsOn }, new Date())
  }
}
