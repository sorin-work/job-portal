import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { LlmPurpose } from '#domain/llm'

/** One use of a model, or of a calculation that sorts people. The list is in sources.ts. */
export type ModelUse = {
  /** Stored with the counts of deleted rows, so it stays once it is used. */
  key: string
  /** Whose switched-off model takes the use away. Null for a calculation without a model. */
  purpose: LlmPurpose | null
  /** For more than "a model is chosen". */
  inUse?: () => Promise<boolean>
  title: string
  /** Words that are true for every company with this purpose, for a page and for the file. */
  explains: {
    does: string
    gets: string
    notGets: string
    suggests: string
    decides: string
    told: string
    object: string
  }
  /** When the company has a model of its own: what goes to the site's all the same. */
  exceptOwn?: string
  /** What the auditor gets about each time, or why there is nothing to list. */
  record: RecordFile | { none: string }
}

export type Cell = string | number | null

/** One suggestion next to one application. */
export type Suggestion<Column extends string = string> = {
  applicationId: number
  /** When it was made. Decides the month it belongs to; the file shows the day. */
  at: Date
  /** Null is "not recorded", which is so for rows from before it was stored. */
  by: { model: string | null; own: boolean | null; instructions: string | null }
  /** A person put something else in its place. */
  changed?: boolean
  cells: Record<Column, Cell>
}

export type RecordContext = {
  trx: TransactionClientContract
  /** "a person of the team (recruiter)": the role of today, and never a name. */
  personOf: (userId: number | null) => string
}

/**
 * A CSV file. Applicant, advert, day, model and instructions stand in front of
 * the columns and the next step of the application behind them, for every file.
 *
 * Leave out what people wrote, titles, names, times and ids: a test fills the
 * tables with a marker and looks for it. `rows` gets some applications of
 * accounts that exist and answers with everything about them, whenever it was.
 */
export type RecordFile = {
  name: string
  /** What one row is, in the plural: "suggested scores". */
  counts: string
  about: string
  /** What stands in each column, for the README. */
  columns: Record<string, string>
  rows: (applicationIds: number[], context: RecordContext) => Promise<Suggestion[]>
}

/** Only so that the columns of the rows are checked against those of the file. */
export function recordFile<Column extends string>(
  file: Omit<RecordFile, 'columns' | 'rows'> & {
    columns: Record<Column, string>
    rows: (
      applicationIds: number[],
      context: RecordContext
    ) => Promise<Array<Suggestion<NoInfer<Column>>>>
  }
): RecordFile {
  return file
}
