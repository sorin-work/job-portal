import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ExportFile } from '#domain/data_export'
import type { StoredFile } from '#services/data_export/files'
import { isLeftOut, placesOf, type Column, type Exported } from '#services/data_export/entry'
import { TABLES } from '#services/data_export/tables'

/**
 * Reads what tables.ts describes. Nothing is loaded at once: rows come a few at
 * a time with everything that hangs on them, so the memory it needs does not
 * grow with how much somebody has.
 *
 * Every query has the account in it. What hangs on something is found through
 * its parent, and the parent through the account, so a mistake in one entry
 * cannot open the rows of somebody else.
 */

/** Rows of the first level at a time. Some have a hundred runs of code below them. */
const AT_ONCE = 5

type Place = { table: string; spec: Exported }
type Row = Record<string, unknown>

const PLACES: Place[] = Object.entries(TABLES).flatMap(([table, entry]) =>
  placesOf(entry).map((spec) => ({ table, spec }))
)

/** Which rows of the table are this person's, as a condition on `t`. */
function whose(spec: Exported): string {
  const condition =
    'user' in spec
      ? `t.${spec.user} = :person`
      : 'where' in spec
        ? spec.where
        : `t.${spec.within.by} in (select t.id from ${spec.within.table} t where ${whose(parentOf(spec.within.table))})`
  return spec.only ? `${condition} and (${spec.only.sql})` : condition
}

function parentOf(table: string): Exported {
  const [parent] = placesOf(TABLES[table])
  if (!parent) throw new Error(`Something hangs on ${table}, which is not exported`)
  return parent
}

const goesOut = (column: Column): column is Exclude<Column, { leftOut: string }> =>
  typeof column === 'string' || !isLeftOut(column)

const nameOf = (column: Exclude<Column, { leftOut: string }>) =>
  typeof column === 'string' ? column : column.as

/** The columns that go out, under their names in the archive. */
function outgoing({ columns, also = {} }: Exported) {
  const parts = Object.entries(also).map(([name, expression]) => ({ name, expression }))
  for (const [column, how] of Object.entries(columns)) {
    if (!goesOut(how)) continue
    const expression = (typeof how === 'object' && how.sql) || `t.${column}`
    parts.push({ name: nameOf(how), expression })
  }
  return parts
}

/** Tables without an id are sorted by when a row was made. */
const ORDER = `cast(to_jsonb(t) ->> 'id' as bigint), to_jsonb(t) ->> 'created_at'`

async function query(
  { table, spec }: Place,
  trx: TransactionClientContract,
  values: { person: number; parents?: number[]; skip?: number }
) {
  const pairs = outgoing(spec).map(({ name, expression }) => `'${name}', ${expression}`)
  const by = 'within' in spec ? `t.${spec.within.by}` : 'null'
  const { rows } = await trx.rawQuery(
    `select cast(to_jsonb(t) ->> 'id' as bigint) as id, ${by} as parent,
            json_build_object(${pairs.join(', ')}) as data
     from ${table} t
     where ${whose(spec)} ${values.parents ? `and ${by} = any(:parents)` : ''}
     order by ${ORDER}
     ${values.skip === undefined ? '' : `limit ${AT_ONCE} offset ${values.skip}`}`,
    values as any
  )
  return rows.map((row: { id: string | null; parent: number | null; data: Row }) => ({
    id: row.id === null ? null : Number(row.id),
    parent: row.parent,
    data: row.data,
  })) as Array<{ id: number | null; parent: number | null; data: Row }>
}

/** What is asked for each stored file: where it is in the archive, or where else. */
export type FileNote = (kind: StoredFile, id: number, key: string) => unknown

export class PersonalData {
  constructor(
    private person: number,
    private trx: TransactionClientContract,
    private fileNote: FileNote
  ) {}

  /** The lists of a file, the one it is named after first. */
  listsOf(file: ExportFile) {
    return rootsOf(file).map(({ spec }) => ({ name: spec.list, one: spec.one ?? false }))
  }

  /** The rows of one list, with everything below them. */
  async *rows(file: ExportFile, list: string): AsyncGenerator<Row> {
    const place = rootsOf(file).find(({ spec }) => spec.list === list)!
    for (let skip = 0; ; skip += AT_ONCE) {
      const rows = await this.#complete(place, { skip })
      yield* rows.map(({ data }) => data)
      if (rows.length < AT_ONCE) return
    }
  }

  async #complete(place: Place, which: { skip?: number; parents?: number[] }) {
    const rows = await query(place, this.trx, { person: this.person, ...which })
    for (const row of rows) this.#finish(place.spec, row)
    const ids = rows.flatMap(({ id }) => (id === null ? [] : [id]))
    for (const child of childrenOf(place)) {
      const { list, one } = child.spec
      const below = ids.length ? await this.#complete(child, { parents: ids }) : []
      for (const row of rows) {
        const mine = below.filter(({ parent }) => parent === row.id).map(({ data }) => data)
        row.data[list] = one ? (mine[0] ?? null) : mine
      }
    }
    return rows
  }

  /** What SQL cannot do: parts of stored JSON, and files. */
  #finish({ columns }: Exported, { id, data }: { id: number | null; data: Row }) {
    for (const how of Object.values(columns)) {
      if (typeof how === 'string' || isLeftOut(how) || data[how.as] === null) continue
      const value = data[how.as]
      if (how.file) data[how.as] = this.fileNote(how.file, id ?? this.person, value as string)
      else if (how.make) data[how.as] = how.make(value)
    }
  }
}

function rootsOf(file: ExportFile): Place[] {
  return PLACES.filter(
    ({ spec }) =>
      spec.file === file &&
      !('within' in spec && placesOf(TABLES[spec.within.table]).some((up) => up.file === file))
  ).sort((a, b) => Number(b.spec.list === file) - Number(a.spec.list === file))
}

function childrenOf({ table, spec }: Place): Place[] {
  return PLACES.filter(
    ({ spec: child }) =>
      'within' in child && child.within.table === table && child.file === spec.file
  )
}

export type KeptFile = { kind: StoredFile; id: number; key: string }

/** Every stored file of this person that an exported column names. */
export async function keptFiles(person: number, trx: TransactionClientContract) {
  const found: KeptFile[] = []
  for (const { table, spec } of PLACES) {
    for (const [column, how] of Object.entries(spec.columns)) {
      if (typeof how === 'string' || isLeftOut(how) || !how.file) continue
      const { rows } = await trx.rawQuery(
        `select cast(to_jsonb(t) ->> 'id' as bigint) as id, t.${column} as key from ${table} t
         where ${whose(spec)} and t.${column} is not null order by ${ORDER}`,
        { person }
      )
      for (const row of rows) {
        found.push({ kind: how.file, id: Number(row.id ?? person), key: row.key })
      }
    }
  }
  return found
}
