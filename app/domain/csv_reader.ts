/** Reading CSV that somebody else wrote. Writing it is in csv.ts. */

export const CSV_LIMITS = { rows: 5000, cells: 200 } as const

/** Not CSV, or more of it than is read. */
export class CsvUnreadable extends Error {}

/**
 * Rows of cells, separated by commas. A cell in quotes may hold commas, line
 * breaks and, doubled, quotes. Line ends may be of any kind, a byte order mark
 * is dropped and so are empty lines. A quote that never ends would swallow the
 * rest of the file, so it is refused.
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let at = 0

  const endRow = () => {
    if (row.length > 1 || row[0]?.trim()) rows.push(row)
    if (rows.length > CSV_LIMITS.rows) throw new CsvUnreadable('too many rows')
    row = []
  }

  while (at < text.length) {
    let cell = ''
    if (text[at] === '"') {
      at++
      for (;;) {
        const quote = text.indexOf('"', at)
        if (quote === -1) throw new CsvUnreadable('a quote without an end')
        cell += text.slice(at, quote)
        at = quote + 1
        if (text[at] !== '"') break
        cell += '"'
        at++
      }
    }
    // Outside of quotes, also what follows the closing one, as spreadsheets do.
    const from = at
    while (at < text.length && text[at] !== ',' && text[at] !== '\n' && text[at] !== '\r') at++
    cell += text.slice(from, at)
    row.push(cell)
    if (row.length > CSV_LIMITS.cells) throw new CsvUnreadable('too many columns')

    if (text[at] === ',') {
      at++
      // A comma at the very end has an empty cell behind it.
      if (at === text.length) row.push('')
      continue
    }
    if (text[at] === '\r' && text[at + 1] === '\n') at++
    at++
    endRow()
  }
  endRow()
  return rows
}
