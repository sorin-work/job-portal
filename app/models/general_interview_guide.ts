import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import type { GeneralField } from '#domain/general_interview'
import type { InterviewGuideCopy, InterviewTopic } from '#domain/interview'

/** One version of the guide of a field. The content of a row never changes. */
export default class GeneralInterviewGuide extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare field: GeneralField

  @column()
  declare version: number

  /** Whether it can be taken. Only that of the newest version counts. */
  @column()
  declare enabled: boolean

  @column()
  declare introduction: string | null

  // The driver would send a list as a PostgreSQL array.
  @column({ prepare: (value) => JSON.stringify(value) })
  declare topics: InterviewTopic[]

  @column()
  declare minutes: number

  @column()
  declare maxQuestions: number

  @column()
  declare createdById: number | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => User, { foreignKey: 'createdById' })
  declare createdBy: BelongsTo<typeof User>

  /** The newest version, which is the one that is used. */
  static current(field: GeneralField) {
    return this.query().where('field', field).orderBy('version', 'desc').first()
  }

  copy(): InterviewGuideCopy {
    return {
      introduction: this.introduction,
      topics: this.topics,
      minutes: this.minutes,
      maxQuestions: this.maxQuestions,
    }
  }
}
