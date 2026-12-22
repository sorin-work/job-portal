/**
 * What is in a recording from a browser, read from the file itself: the
 * name, the type and the length a page sends along are claims. Browsers
 * record into three containers, WebM, Ogg and MP4. Only the structure is
 * read, no sound or picture is decoded.
 */

export type MediaContainer = 'webm' | 'ogg' | 'mp4'

export type MediaFacts = {
  container: MediaContainer
  hasAudio: boolean
  hasVideo: boolean
  /** Counted from the parts of the file: a browser writes no length into a WebM. */
  seconds: number
}

/**
 * The readers below say which part of the file they need next and are given
 * what there is of it. So the same code reads a file in memory and one on
 * disk that is too large for that.
 */
type Reading = Generator<{ at: number; length: number }, MediaFacts | null, Uint8Array>

/** No part is longer, whatever a broken file says about itself. */
const PART_MAX = 1024 * 1024
/** What is read from the disk at once. Most of what comes next is in it. */
const WINDOW = 64 * 1024

function* inspect(size: number): Reading {
  const facts = (yield* readWebm(size)) ?? (yield* readOgg(size)) ?? (yield* readMp4(size))
  if (!facts || (!facts.hasAudio && !facts.hasVideo)) return null
  return Number.isFinite(facts.seconds) && facts.seconds > 0 ? facts : null
}

/** Null for anything else, and for a file with nothing recorded in it. */
export function inspectMedia(bytes: Uint8Array): MediaFacts | null {
  const reading = inspect(bytes.length)
  let step = reading.next()
  while (!step.done) {
    const { at, length } = step.value
    step = reading.next(bytes.subarray(at, at + length))
  }
  return step.value
}

/** The same for a file that `read` gets piece by piece, so that a video needs no memory. */
export async function inspectMediaParts(
  size: number,
  read: (at: number, length: number) => Promise<Uint8Array>
): Promise<MediaFacts | null> {
  const reading = inspect(size)
  let from = 0
  let there: Uint8Array = new Uint8Array()
  let step = reading.next()
  while (!step.done) {
    const { at, length } = step.value
    const end = Math.min(at + length, size)
    if (at < from || end > from + there.length) {
      from = at
      there = await read(at, Math.max(length, WINDOW))
    }
    step = reading.next(there.subarray(at - from, at - from + length))
  }
  return step.value
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function ascii(bytes: Uint8Array, start: number, length: number) {
  return String.fromCharCode(...bytes.subarray(start, start + length))
}

/* ------------------------------------------------------------------ WebM */

const EBML = {
  header: 0x1a45dfa3,
  segment: 0x18538067,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackType: 0x83,
  cluster: 0x1f43b675,
  timecode: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
}
/** Their content is more elements, which are read as if they stood outside. */
const OPENED = new Set([
  EBML.segment,
  EBML.info,
  EBML.tracks,
  EBML.trackEntry,
  EBML.cluster,
  EBML.blockGroup,
])
const READ = new Set([
  EBML.timecodeScale,
  EBML.duration,
  EBML.trackType,
  EBML.timecode,
  EBML.simpleBlock,
  EBML.block,
])

/** An EBML number: the zeros in front say how many bytes it has. */
function vint(bytes: Uint8Array, at: number, longest: number) {
  const first = bytes[at]
  if (!first) return null
  const length = Math.clz32(first) - 23
  if (length > longest || at + length > bytes.length) return null
  let raw = first
  let value = first & (0xff >> length)
  let unknown = value === 0xff >> length
  for (let i = 1; i < length; i++) {
    const byte = bytes[at + i]
    raw = raw * 256 + byte
    value = value * 256 + byte
    if (byte !== 0xff) unknown = false
  }
  return { length, raw, value, unknown }
}

function uint(bytes: Uint8Array, start: number, length: number) {
  let value = 0
  for (let i = 0; i < length; i++) value = value * 256 + bytes[start + i]
  return value
}

function* readWebm(size: number): Reading {
  const start = yield { at: 0, length: 4 }
  if (start.length < 4 || view(start).getUint32(0) !== EBML.header) return null
  let hasAudio = false
  let hasVideo = false
  let scale = 1_000_000
  let written = 0
  let cluster = 0
  let last = 0

  let at = 0
  while (at < size) {
    const head = yield { at, length: 12 }
    const id = vint(head, 0, 4)
    const length = id && vint(head, id.length, 8)
    if (!id || !length) break
    const from = at + id.length + length.length
    if (OPENED.has(id.raw)) {
      at = from
      continue
    }
    // Only what is opened may leave its length open.
    if (length.unknown) break
    const end = from + length.value
    // The last block can be cut short when the browser is stopped.
    if (end > size) break
    if (READ.has(id.raw)) {
      const content = yield { at: from, length: Math.min(length.value, 10) }
      const number = () => uint(content, 0, Math.min(content.length, 8))
      if (id.raw === EBML.timecodeScale) scale = number()
      else if (id.raw === EBML.duration) {
        if (content.length === 8) written = view(content).getFloat64(0)
        else if (content.length === 4) written = view(content).getFloat32(0)
      } else if (id.raw === EBML.trackType) {
        const type = number()
        if (type === 1) hasVideo = true
        if (type === 2) hasAudio = true
      } else if (id.raw === EBML.timecode) cluster = number()
      else {
        const track = vint(content, 0, 8)
        if (track && track.length + 2 <= content.length) {
          last = Math.max(last, cluster + view(content).getInt16(track.length))
        }
      }
    }
    at = end
  }
  const longest = Math.max(last, Number.isFinite(written) ? written : 0)
  return { container: 'webm', hasAudio, hasVideo, seconds: (longest * scale) / 1e9 }
}

/* ------------------------------------------------------------------- Ogg */

function* readOgg(size: number): Reading {
  if (ascii(yield { at: 0, length: 4 }, 0, 4) !== 'OggS') return null
  let hasAudio = false
  let hasVideo = false
  let rate = 48_000
  let skipped = 0
  let last = 0

  let at = 0
  while (at + 27 <= size) {
    // The head, up to 255 lengths, and as much of the content as says what it is.
    const page = yield { at, length: 27 + 255 + 30 }
    if (ascii(page, 0, 4) !== 'OggS') break
    const data = view(page)
    const start = 27 + page[26]
    if (at + start > size) break
    let length = 0
    for (let i = 27; i < start; i++) length += page[i]
    if (at + start + length > size) break

    // The first page of every stream says what it is.
    if (page[5] & 2) {
      if (ascii(page, start, 8) === 'OpusHead' && length >= 19) {
        hasAudio = true
        skipped = data.getUint16(start + 10, true)
      } else if (ascii(page, start, 7) === '\x01vorbis' && length >= 30) {
        hasAudio = true
        rate = data.getUint32(start + 12, true) || rate
      } else hasVideo = true
    }
    const position = data.getBigInt64(6, true)
    if (position > 0n) last = Math.max(last, Number(position))
    at += start + length
  }
  return { container: 'ogg', hasAudio, hasVideo, seconds: Math.max(0, last - skipped) / rate }
}

/* ------------------------------------------------------------------- MP4 */

const MP4_OPENED = new Set(['moov', 'trak', 'mdia', 'mvex', 'moof', 'traf'])
const MP4_READ = new Set(['mvhd', 'mdhd', 'tkhd', 'hdlr', 'trex', 'tfhd', 'tfdt', 'trun'])

/** The numbers of a box; 0 where the file ends before them. */
function numbers(bytes: Uint8Array) {
  const data = view(bytes)
  return {
    u32: (at: number) => (at + 4 <= bytes.length ? data.getUint32(at) : 0),
    u64: (at: number) => (at + 8 <= bytes.length ? Number(data.getBigUint64(at)) : 0),
  }
}

function* readMp4(size: number): Reading {
  const first = yield { at: 0, length: 12 }
  if (first.length < 12 || ascii(first, 4, 4) !== 'ftyp') return null
  let hasAudio = false
  let hasVideo = false
  /** Units a second and the usual length of a sample, by track. */
  const scales = new Map<number, number>()
  const defaults = new Map<number, number>()
  /** Where the fragments of a track have got to. */
  const reached = new Map<number, number>()
  let track = 0
  let sample = 0
  let seconds = 0

  let at = 0
  while (at + 8 <= size) {
    const head = yield { at, length: 16 }
    let length = numbers(head).u32(0)
    let start = at + 8
    if (length === 1 && head.length === 16) {
      length = numbers(head).u64(8)
      start = at + 16
    } else if (length === 0) length = size - at
    if (length < start - at) break
    const name = ascii(head, 4, 4)
    if (MP4_OPENED.has(name)) {
      at = start
      continue
    }
    if (MP4_READ.has(name)) {
      // The length of every sample can be in a trun, everything else is short.
      const inside = Math.min(at + length, size) - start
      const content = yield {
        at: start,
        length: name === 'trun' ? Math.min(inside, PART_MAX) : 40,
      }
      const { u32, u64 } = numbers(content)
      const wide = content[0] === 1
      const flags = u32(0) & 0xffffff
      if (name === 'mvhd' || name === 'mdhd') {
        const scale = u32(wide ? 20 : 12)
        const duration = wide ? u64(24) : u32(16)
        if (name === 'mdhd') scales.set(track, scale)
        // All ones, or nothing, while the file is still being written.
        if (scale && duration < 0xffffffff) seconds = Math.max(seconds, duration / scale)
      } else if (name === 'tkhd') track = u32(wide ? 20 : 12)
      else if (name === 'hdlr') {
        const kind = ascii(content, 8, 4)
        if (kind === 'soun') hasAudio = true
        if (kind === 'vide') hasVideo = true
      } else if (name === 'trex') defaults.set(u32(4), u32(12))
      else if (name === 'tfhd') {
        track = u32(4)
        const before = (flags & 1 ? 8 : 0) + (flags & 2 ? 4 : 0)
        sample = flags & 8 ? u32(8 + before) : (defaults.get(track) ?? 0)
      } else if (name === 'tfdt') {
        reached.set(track, Math.max(wide ? u64(4) : u32(4), reached.get(track) ?? 0))
      } else {
        const count = u32(4)
        let entry = 8 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0)
        const step = [0x100, 0x200, 0x400, 0x800].filter((flag) => flags & flag).length * 4
        let lasts = 0
        if (flags & 0x100) {
          for (let i = 0; i < count && entry + step <= content.length; i++, entry += step) {
            lasts += u32(entry)
          }
        } else lasts = count * sample
        const until = (reached.get(track) ?? 0) + lasts
        reached.set(track, until)
        const scale = scales.get(track)
        if (scale) seconds = Math.max(seconds, until / scale)
      }
    }
    at += length
  }
  return { container: 'mp4', hasAudio, hasVideo, seconds }
}
