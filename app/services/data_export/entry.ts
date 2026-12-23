import type { ExportFile } from '#domain/data_export'
import type { StoredFile } from '#services/data_export/files'

/**
 * How a table is described in tables.ts. Expressions in SQL name the row as
 * `t`; `:person` is the id of the account whose data is wanted.
 */

/** Why something is not in the archive, for whoever reads the list later. */
export type LeftOut = { leftOut: string }

export type Column =
  /** The name it gets in the archive. */
  | string
  | LeftOut
  | {
      as: string
      /** What to select instead of the column. */
      sql?: string
      /** For JSON of which only a part may go out. Not called for null. */
      make?: (value: any) => unknown
      /** The column is a storage key, and the file goes into the archive. */
      file?: StoredFile
    }

export type Exported = {
  file: ExportFile
  /** The name its rows stand under. */
  list: string
  columns: Record<string, Column>
  /** What stands first in every row and is in no column of it: names, numbers. */
  also?: Record<string, string>
  /** Rows that stay here, by a condition for those that go, and why. */
  only?: { sql: string; because: string }
  /** There is one at most, so it is no list. */
  one?: boolean
} & /** Whose row it is. One of these three; the first two are the usual ones. */ (
  | { user: string }
  | { within: { table: string; by: string } }
  | { where: string; knownBy: string[] }
)

export type Entry = LeftOut | Exported | Exported[]

export const leaveOut = (reason: string): LeftOut => ({ leftOut: reason })
export const sql = (as: string, expression: string): Column => ({ as, sql: expression })
export const made = (as: string, make: (value: any) => unknown, expression?: string): Column => ({
  as,
  make,
  sql: expression,
})
export const file = (as: string, stored: StoredFile): Column => ({ as, file: stored })

export const isLeftOut = (entry: Entry | Column): entry is LeftOut =>
  typeof entry === 'object' && 'leftOut' in entry

/** The places in the archive that a table goes to. Usually one. */
export function placesOf(entry: Entry): Exported[] {
  if (isLeftOut(entry)) return []
  return Array.isArray(entry) ? entry : [entry]
}

/** Columns that need no line, because the place says it: whose row it is. */
export function understood(place: Exported): string[] {
  if ('user' in place) return ['id', place.user]
  if ('within' in place) return ['id', place.within.by]
  return ['id', ...place.knownBy]
}
