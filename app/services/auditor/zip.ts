import { once } from 'node:events'
import { crc32, createDeflateRaw, type DeflateRaw } from 'node:zlib'

/**
 * Writes a ZIP file in memory. Text goes in piece by piece and is packed at
 * once, so what stays in memory is the small end of it. Names are ASCII; there
 * is no ZIP64, so 4 GB is the end.
 */
class Entry {
  #deflate: DeflateRaw = createDeflateRaw()
  #parts: Buffer[] = []
  #crc = 0
  #size = 0

  constructor(readonly name: string) {
    this.#deflate.on('data', (part: Buffer) => this.#parts.push(part))
  }

  async write(text: string) {
    const bytes = Buffer.from(text)
    this.#crc = crc32(bytes, this.#crc)
    this.#size += bytes.length
    if (!this.#deflate.write(bytes)) await once(this.#deflate, 'drain')
  }

  async finish() {
    const ended = once(this.#deflate, 'end')
    this.#deflate.end()
    await ended
    const packed = Buffer.concat(this.#parts)
    // Version, flags and method, time and day, then checksum and sizes.
    const fields = Buffer.alloc(26)
    fields.writeUInt16LE(20, 0)
    fields.writeUInt16LE(8, 4)
    // 1 January 1980: when it was made stands in the file itself.
    fields.writeUInt16LE(0x21, 8)
    fields.writeUInt32LE(this.#crc, 10)
    fields.writeUInt32LE(packed.length, 14)
    fields.writeUInt32LE(this.#size, 18)
    fields.writeUInt16LE(this.name.length, 22)
    return { fields, packed, name: Buffer.from(this.name, 'ascii') }
  }
}

export class ZipWriter {
  #entries: Entry[] = []

  entry(name: string): Pick<Entry, 'write'> {
    const entry = new Entry(name)
    this.#entries.push(entry)
    return entry
  }

  async add(name: string, text: string) {
    await this.entry(name).write(text)
  }

  async finish(): Promise<Buffer> {
    const parts: Buffer[] = []
    const directory: Buffer[] = []
    let offset = 0
    for (const entry of this.#entries) {
      const { fields, packed, name } = await entry.finish()
      const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), fields, name])
      parts.push(local, packed)
      const tail = Buffer.alloc(14)
      tail.writeUInt32LE(offset, 10)
      directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), fields, tail, name)
      offset += local.length + packed.length
    }
    const list = Buffer.concat(directory)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(this.#entries.length, 8)
    end.writeUInt16LE(this.#entries.length, 10)
    end.writeUInt32LE(list.length, 12)
    end.writeUInt32LE(offset, 16)
    return Buffer.concat([...parts, list, end])
  }
}
