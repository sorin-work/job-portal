import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { CodeLanguage, RunKind, RunStatus, TestResult } from '#domain/coding'

const json = { prepare: (value: unknown) => (value ? JSON.stringify(value) : null) }

export default class CodingRun extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare attemptId: number

  @column()
  declare kind: RunKind

  @column()
  declare status: RunStatus

  @column()
  declare language: CodeLanguage

  @column()
  declare code: string

  /** In the order of the tests in the attempt's copy of the exercise. */
  @column(json)
  declare visibleResults: TestResult[] | null

  /** For the team only. */
  @column({ ...json, serializeAs: null })
  declare hiddenResults: TestResult[] | null

  @column()
  declare tries: number

  @column.dateTime()
  declare startedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime
}
