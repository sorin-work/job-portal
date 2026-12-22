import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Job from '#models/job'
import type { InterviewGuideCopy, InterviewTopic } from '#domain/interview'

export default class InterviewGuide extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare enabled: boolean

  /** Whoever applies is invited straight away. */
  @column()
  declare inviteEveryone: boolean

  @column()
  declare introduction: string | null

  // The driver would send a list as a PostgreSQL array.
  @column({ prepare: (value) => JSON.stringify(value) })
  declare topics: InterviewTopic[]

  @column()
  declare minutes: number

  @column()
  declare maxQuestions: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>

  copy(): InterviewGuideCopy {
    return {
      introduction: this.introduction,
      topics: this.topics,
      minutes: this.minutes,
      maxQuestions: this.maxQuestions,
    }
  }
}
