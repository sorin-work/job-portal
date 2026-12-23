import { crc32, deflateRawSync } from 'node:zlib'

export type ZipFile = {
  name: string
  data: string | Buffer
  /** Stored as it is instead of deflated. */
  stored?: boolean
  /** Lies in the headers, for archives that are an attack. */
  flags?: number
  method?: number
  size?: number
  crc?: number
  localName?: string
  offset?: number
}

/** A ZIP file, honest or not. */
export function makeZip(
  files: ZipFile[],
  end: { count?: number; comment?: string; start?: number } = {}
) {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const data = Buffer.from(file.data)
    const packed = file.stored ? data : deflateRawSync(data)
    const name = Buffer.from(file.name)
    const localName = Buffer.from(file.localName ?? file.name)
    const fields = Buffer.alloc(20)
    fields.writeUInt16LE(file.flags ?? 0, 0)
    fields.writeUInt16LE(file.method ?? (file.stored ? 0 : 8), 2)
    fields.writeUInt32LE(file.crc ?? crc32(data), 8)
    fields.writeUInt32LE(packed.length, 12)
    fields.writeUInt32LE(file.size ?? data.length, 16)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    fields.copy(local, 6)
    local.writeUInt16LE(localName.length, 26)
    parts.push(local, localName, packed)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    fields.copy(entry, 8)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(file.offset ?? offset, 42)
    directory.push(entry, name)
    offset += 30 + localName.length + packed.length
  }
  const list = Buffer.concat(directory)
  const comment = Buffer.from(end.comment ?? '')
  const tail = Buffer.alloc(22)
  tail.writeUInt32LE(0x06054b50, 0)
  tail.writeUInt16LE(end.count ?? files.length, 8)
  tail.writeUInt16LE(end.count ?? files.length, 10)
  tail.writeUInt32LE(list.length, 12)
  tail.writeUInt32LE(end.start ?? offset, 16)
  tail.writeUInt16LE(comment.length, 20)
  return Buffer.concat([...parts, list, tail, comment])
}
