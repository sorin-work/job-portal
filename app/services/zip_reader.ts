import { promisify } from 'node:util'
import { crc32, inflateRaw } from 'node:zlib'

/**
 * Reads a few small files out of a ZIP that a stranger sent.
 *
 * It is written for that and nothing else, which is why it is not a library:
 * the caller names the files it wants, only those are unpacked, into memory,
 * and zlib itself stops at the limit instead of somebody checking afterwards.
 * No name from the archive is ever used as a path. What a small archive does
 * not need is refused: ZIP64, encryption, several disks, other methods of
 * compression. An archive inside the archive is a file like any other, so it
 * is not opened.
 */

export const ZIP_LIMITS = {
  /** Files in the archive, wanted or not. */
  entries: 2000,
  /** The list of all files in it. */
  directoryBytes: 1024 * 1024,
  /** One unpacked file. */
  fileBytes: 2 * 1024 * 1024,
} as const

export type ZipReason = 'broken' | 'encrypted' | 'unsupported' | 'too_big' | 'duplicate'

export class ZipRefused extends Error {
  constructor(readonly reason: ZipReason) {
    super(`zip: ${reason}`)
  }
}

const inflate = promisify(inflateRaw) as (
  data: Buffer,
  options: { maxOutputLength: number }
) => Promise<Buffer>

const END = 0x06054b50
const DIRECTORY_ENTRY = 0x02014b50
const LOCAL_HEADER = 0x04034b50
const END_BYTES = 22
/** Encrypted, strongly encrypted, or with an encrypted directory. */
const ENCRYPTED = 0x0001 | 0x0040 | 0x2000

type Entry = {
  rawName: Buffer
  flags: number
  method: number
  crc: number
  packed: number
  unpacked: number
  offset: number
}

/**
 * The wanted files that are in the archive, by the name asked for. Capitals do
 * not matter. When everything lies in a folder that is fine; of two files with
 * the same name the one nearer to the top counts, and two equally near are
 * refused, because nobody can say which of them is meant.
 */
export async function readFromZip<Name extends string>(
  zip: Buffer,
  wanted: readonly Name[]
): Promise<Map<Name, Buffer>> {
  const { entries, directoryStart } = readDirectory(zip)
  const chosen = new Map<Name, { entry: Entry; depth: number; twice: boolean }>()
  for (const entry of entries) {
    const path = entry.rawName.toString('utf8').split(/[\\/]/)
    const base = path.at(-1)!.toLowerCase()
    const name = wanted.find((one) => one.toLowerCase() === base)
    if (!name) continue
    const before = chosen.get(name)
    const depth = path.length
    if (!before || depth < before.depth) chosen.set(name, { entry, depth, twice: false })
    else if (depth === before.depth) before.twice = true
  }

  const files = new Map<Name, Buffer>()
  for (const [name, { entry, twice }] of chosen) {
    if (twice) throw new ZipRefused('duplicate')
    files.set(name, await unpack(zip, entry, directoryStart))
  }
  return files
}

/** The list at the end of the archive, which is what other programs show. */
function readDirectory(zip: Buffer) {
  const end = findEnd(zip)
  const count = zip.readUInt16LE(end + 10)
  const size = zip.readUInt32LE(end + 12)
  const directoryStart = zip.readUInt32LE(end + 16)
  if (count === 0xffff || size === 0xffffffff || directoryStart === 0xffffffff) {
    throw new ZipRefused('unsupported')
  }
  if (zip.readUInt16LE(end + 4) !== 0 || zip.readUInt16LE(end + 6) !== 0) {
    throw new ZipRefused('unsupported')
  }
  if (count > ZIP_LIMITS.entries || size > ZIP_LIMITS.directoryBytes) {
    throw new ZipRefused('too_big')
  }
  if (directoryStart + size !== end) throw new ZipRefused('broken')

  const entries: Entry[] = []
  let at = directoryStart
  for (let index = 0; index < count; index++) {
    if (at + 46 > end || zip.readUInt32LE(at) !== DIRECTORY_ENTRY) throw new ZipRefused('broken')
    const nameBytes = zip.readUInt16LE(at + 28)
    const next = at + 46 + nameBytes + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
    if (next > end) throw new ZipRefused('broken')
    entries.push({
      rawName: zip.subarray(at + 46, at + 46 + nameBytes),
      flags: zip.readUInt16LE(at + 8),
      method: zip.readUInt16LE(at + 10),
      crc: zip.readUInt32LE(at + 16),
      packed: zip.readUInt32LE(at + 20),
      unpacked: zip.readUInt32LE(at + 24),
      offset: zip.readUInt32LE(at + 42),
    })
    at = next
  }
  // Entries that the count does not mention would be there for somebody else.
  if (at !== end) throw new ZipRefused('broken')
  return { entries, directoryStart }
}

function findEnd(zip: Buffer) {
  const first = Math.max(0, zip.length - END_BYTES - 0xffff)
  for (let at = zip.length - END_BYTES; at >= first; at--) {
    // Its comment has to reach the end of the file exactly.
    if (zip.readUInt32LE(at) !== END) continue
    if (at + END_BYTES + zip.readUInt16LE(at + 20) === zip.length) return at
  }
  throw new ZipRefused('broken')
}

async function unpack(zip: Buffer, entry: Entry, directoryStart: number) {
  if (entry.flags & ENCRYPTED) throw new ZipRefused('encrypted')
  if (entry.method !== 0 && entry.method !== 8) throw new ZipRefused('unsupported')
  if (entry.packed === 0xffffffff || entry.unpacked === 0xffffffff) {
    throw new ZipRefused('unsupported')
  }
  if (entry.unpacked > ZIP_LIMITS.fileBytes) throw new ZipRefused('too_big')

  const at = entry.offset
  if (at + 30 > directoryStart || zip.readUInt32LE(at) !== LOCAL_HEADER) {
    throw new ZipRefused('broken')
  }
  const nameEnd = at + 30 + zip.readUInt16LE(at + 26)
  const start = nameEnd + zip.readUInt16LE(at + 28)
  // The file names itself once more. Another name would mean that this archive
  // looks different to different programs.
  if (start + entry.packed > directoryStart) throw new ZipRefused('broken')
  if (!zip.subarray(at + 30, nameEnd).equals(entry.rawName)) throw new ZipRefused('broken')

  const packed = zip.subarray(start, start + entry.packed)
  const data = entry.method === 0 ? Buffer.from(packed) : await inflated(packed)
  if (data.length !== entry.unpacked || crc32(data) !== entry.crc) throw new ZipRefused('broken')
  return data
}

async function inflated(packed: Buffer) {
  try {
    // The size in the directory is only a claim; this is the limit that holds.
    return await inflate(packed, { maxOutputLength: ZIP_LIMITS.fileBytes })
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    throw new ZipRefused(code === 'ERR_BUFFER_TOO_LARGE' ? 'too_big' : 'broken')
  }
}
