import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { CvSuggestions } from '#domain/cv_import'
import type { ImportSource } from '#domain/profile'

export type CvImportStatus = 'reading' | 'asking' | 'ready' | 'failed'

/**
 * One reading of a CV, a GitHub account or a file from LinkedIn: from the
 * click until the candidate has decided. Rows are deleted as soon as they were
 * used, see app/services/cv_import_service.ts.
 */
export default class CvImport extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  @column()
  declare source: ImportSource

  @column()
  declare status: CvImportStatus

  @column()
  declare error: string | null

  @column()
  declare retryable: boolean

  @column({
    prepare: (value: CvSuggestions | null) => (value ? JSON.stringify(value) : null),
    serializeAs: null,
  })
  declare suggestions: CvSuggestions | null

  @column()
  declare cut: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  get isRunning() {
    return this.status === 'reading' || this.status === 'asking'
  }
}
