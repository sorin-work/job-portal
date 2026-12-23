import { CsvUnreadable, parseCsv } from './csv_reader.js'
import { WORK_LIMITS } from './work_checks.js'

/** Pieces of work from a CSV file, in the shape a program sends them in. */

/** Columns of the file and the fields they are. */
const COLUMNS = { place: 'place_id', id: 'id', title: 'title', text: 'text', link: 'url' } as const
/** In the file we offer, for whoever fills it in. Not read. */
const IGNORED = ['name']

export const FILE_HEADER = ['place', 'name', 'id', 'title', 'text', 'link']

export type RawPiece = Partial<Record<(typeof COLUMNS)[keyof typeof COLUMNS], string>>

/** The rows as they are, to be checked like those of a program; or why the file cannot be read. */
export function piecesFromCsv(text: string): { pieces: RawPiece[] } | { problem: string } {
  const problem = (message: string) => ({ problem: message })
  if (text.length > WORK_LIMITS.fileSize) {
    return problem('The file is too large. Split it into several.')
  }
  if (text.includes('\uFFFD')) {
    return problem('Some letters of the file cannot be read. Save it as "CSV UTF-8" and try again.')
  }
  let rows: string[][]
  try {
    rows = parseCsv(text)
  } catch (error) {
    if (!(error instanceof CsvUnreadable)) throw error
    return problem(`This is no CSV file we can read: ${error.message}.`)
  }
  const [first = [], ...lines] = rows
  const header = first.map((name) => name.trim().toLowerCase())
  const wanted = 'The first row has to name the columns: place, id, title, text, link.'
  if (header.length === 1 && header[0].includes(';')) {
    return problem(`${wanted} Separate them with commas and not with semicolons.`)
  }
  const missing = ['place', 'id', 'title'].filter((name) => !header.includes(name))
  if (missing.length) return problem(`${wanted} There is no "${missing[0]}".`)
  const unknown = header.find((name) => !(name in COLUMNS) && !IGNORED.includes(name))
  if (unknown !== undefined) return problem(`${wanted} Nobody knows "${unknown}".`)
  if (new Set(header).size < header.length) return problem(`${wanted} Each of them once.`)

  // A row of the file we offer that nobody filled in.
  const filled = lines.filter((line) =>
    header.some((name, at) => name !== 'place' && !IGNORED.includes(name) && line[at]?.trim())
  )
  if (!filled.length) return problem('There is no piece of work in the file.')
  if (filled.length > WORK_LIMITS.file) {
    return problem(`A file can have ${WORK_LIMITS.file} pieces. This one has ${filled.length}.`)
  }
  return {
    pieces: filled.map((line) => {
      const piece: RawPiece = {}
      for (const [at, name] of header.entries()) {
        const value = line[at]?.trim()
        if (value && name in COLUMNS) piece[COLUMNS[name as keyof typeof COLUMNS]] = value
      }
      return piece
    }),
  }
}
