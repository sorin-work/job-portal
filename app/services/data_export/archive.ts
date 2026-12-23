import { createWriteStream } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'
import { ZipFile } from 'yazl'
import db from '@adonisjs/lucid/services/db'
import {
  EXPORT_FILES,
  EXPORT_FILE_KEYS,
  chooseFiles,
  jsonName,
  pathInArchive,
  readmePage,
  type ExportFile,
  type ReadmeFacts,
} from '#domain/data_export'
import User from '#models/user'
import { STORED_FILES, openStored, sizeOfStored } from '#services/data_export/files'
import { PersonalData, keptFiles, type KeptFile } from '#services/data_export/reader'
import { absoluteUrl, appUrl } from '#services/links'

/**
 * Writes the archive of one person into a file, one part after the other: a
 * few rows or a piece of a video are in memory, never more.
 */

type Part = { name: string; content: () => Promise<Readable>; compress: boolean }

type ChosenFile = KeptFile & { size: number; path: string }

export type ArchiveLimits = {
  /** Bytes of CVs, recordings and videos at most. */
  files: number
}

/** Null when the account is gone. */
export async function writeArchive(person: number, path: string, limits: ArchiveLimits) {
  const user = await User.find(person)
  if (!user) return null

  const zip = new ZipFile()
  const written = pipeline(zip.outputStream, createWriteStream(path, { flags: 'wx' }))
  // Where the writing fails is below; without this it would be nobody's for a moment.
  written.catch(() => {})
  const stop = (error: Error) => (zip.outputStream as Readable).destroy(error)
  zip.on('error', stop)
  let stream: Readable | undefined
  try {
    for await (const { name, content, compress } of partsOf(user, limits)) {
      stream = await content()
      zip.addReadStream(stream, name, { compress })
      // The next one is made when this one is written. A full disk ends `written`.
      await Promise.race([finished(stream), written])
    }
    zip.end()
    await written
  } catch (error) {
    stream?.destroy()
    stop(error as Error)
    await written.catch(() => {})
    throw error
  }
  return path
}

async function* partsOf(user: User, limits: ArchiveLimits): AsyncGenerator<Part> {
  const facts: ReadmeFacts = {
    madeAt: new Date(),
    person: { name: user.fullName, email: user.email },
    counts: [],
    files: { inside: 0, links: [], unreadable: [] },
    site: appUrl(),
  }
  let files: ChosenFile[] = []

  // One moment for everything: what changes meanwhile is in all of it or in none.
  const trx = await db.transaction({ isolationLevel: 'repeatable read' })
  try {
    await trx.rawQuery(`set local time zone 'UTC'`)
    const known = await sized(await keptFiles(user.id, trx))
    const inside = chooseFiles(known, limits.files)
    files = known.filter((file) => inside.has(file))
    const noted = new Map(known.map((file) => [`${file.kind}/${file.id}`, file]))
    const data = new PersonalData(user.id, trx, (kind, id) => {
      const file = noted.get(`${kind}/${id}`)
      // It was deleted, or the disk lost it.
      if (!file) return null
      return inside.has(file)
        ? { in_archive: file.path, link: null }
        : { in_archive: null, link: linkTo(file) }
    })
    for (const file of known) {
      if (!inside.has(file)) facts.files.links.push({ url: linkTo(file), size: file.size })
    }

    for (const file of EXPORT_FILE_KEYS) {
      const lists: Array<{ name: string; rows: number }> = []
      yield {
        name: jsonName(file),
        content: async () => Readable.from(jsonOf(file, data, facts.madeAt, lists)),
        compress: true,
      }
      facts.counts.push({ file, lists })
    }
    await trx.commit()
  } catch (error) {
    await trx.rollback()
    throw error
  } finally {
    // Whoever reads this gave up in the middle.
    if (!trx.isCompleted) await trx.rollback()
  }

  for (const file of files) {
    const opened = await openStored(file.key)
    if (!opened) {
      facts.files.unreadable.push(file.path)
      continue
    }
    facts.files.inside += 1
    yield { name: file.path, content: async () => streamOf(opened.handle), compress: false }
  }

  const page = readmePage(facts)
  yield { name: 'README.html', content: async () => Readable.from([page]), compress: true }
}

const streamOf = (handle: FileHandle) => handle.createReadStream()

/** Through a page of ours, because the link to a file itself works for minutes only. */
const linkTo = ({ kind, id }: KeptFile) => absoluteUrl(`/account/export/files/${kind}/${id}`)

async function sized(files: KeptFile[]): Promise<ChosenFile[]> {
  const found: ChosenFile[] = []
  for (const file of files) {
    const size = await sizeOfStored(file.key)
    if (size === null) continue
    const { folder, name } = STORED_FILES[file.kind]
    const id = file.kind === 'profile_cv' ? null : file.id
    found.push({ ...file, size, path: pathInArchive(folder, name, id, file.key) })
  }
  return found
}

/** One JSON file, in pieces. */
async function* jsonOf(
  file: ExportFile,
  data: PersonalData,
  madeAt: Date,
  counts: Array<{ name: string; rows: number }>
) {
  const { title, about } = EXPORT_FILES[file]
  yield `{\n  "what_this_is": ${JSON.stringify(`${title}. ${about}`)},\n`
  yield `  "made_at": ${JSON.stringify(madeAt.toISOString())}`
  for (const { name, one } of data.listsOf(file)) {
    yield `,\n  "${name}": ${one ? '' : '['}`
    let rows = 0
    for await (const row of data.rows(file, name)) {
      const text = JSON.stringify(row, null, 2).replaceAll('\n', one ? '\n  ' : '\n    ')
      yield one ? text : `${rows ? ',' : ''}\n    ${text}`
      rows += 1
      if (one) break
    }
    if (one && !rows) yield 'null'
    if (!one) yield rows ? '\n  ]' : ']'
    counts.push({ name, rows })
  }
  yield '\n}\n'
}
