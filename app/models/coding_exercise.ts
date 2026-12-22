import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Job from '#models/job'
import type { CodeLanguage, ExerciseCopy, ExerciseTest } from '#domain/coding'

// The driver would send a list as a PostgreSQL array.
const json = { prepare: (value: unknown) => JSON.stringify(value) }

export default class CodingExercise extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare jobId: number

  @column()
  declare enabled: boolean

  /** Markdown, like the text of an advert. */
  @column()
  declare text: string

  @column(json)
  declare languages: CodeLanguage[]

  @column(json)
  declare starters: Partial<Record<CodeLanguage, string>>

  @column(json)
  declare visibleTests: ExerciseTest[]

  @column({ ...json, serializeAs: null })
  declare hiddenTests: ExerciseTest[]

  @column()
  declare minutes: number

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null

  @belongsTo(() => Job)
  declare job: BelongsTo<typeof Job>

  copy(): ExerciseCopy {
    return {
      text: this.text,
      languages: this.languages,
      starters: this.starters,
      visibleTests: this.visibleTests,
      hiddenTests: this.hiddenTests,
      minutes: this.minutes,
    }
  }
}
