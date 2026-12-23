import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import WrittenCase from '#models/written_case'
import type { DocumentKind } from '#domain/written_case'

/** Something to read. It never changes, so whoever began with it keeps it. */
export default class CaseDocument extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare caseId: number

  @column()
  declare title: string

  @column()
  declare kind: DocumentKind

  /** The text of a `text`, shown as it is. */
  @column()
  declare body: string | null

  @column({ serializeAs: null })
  declare fileKey: string | null

  @column()
  declare fileName: string | null

  @column()
  declare fileSize: number | null

  /** Not part of the case any more. Attempts that began with it still show it. */
  @column.dateTime()
  declare removedAt: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @belongsTo(() => WrittenCase, { foreignKey: 'caseId' })
  declare case: BelongsTo<typeof WrittenCase>
}
