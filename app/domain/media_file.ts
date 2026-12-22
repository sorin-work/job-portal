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

/** Null for anything else, and for a file with nothing recorded in it. */
export function inspectMedia(bytes: Uint8Array): MediaFacts | null {
  const facts = readWebm(bytes) ?? readOgg(bytes) ?? readMp4(bytes)
  if (!facts || (!facts.hasAudio && !facts.hasVideo)) return null
  return Number.isFinite(facts.seconds) && facts.seconds > 0 ? facts : null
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

function readWebm(bytes: Uint8Array): MediaFacts | null {
  if (bytes.length < 4 || view(bytes).getUint32(0) !== EBML.header) return null
  const data = view(bytes)
  let hasAudio = false
  let hasVideo = false
  let scale = 1_000_000
  let written = 0
  let cluster = 0
  let last = 0

  let at = 0
  while (at < bytes.length) {
    const id = vint(bytes, at, 4)
    const size = id && vint(bytes, at + id.length, 8)
    if (!id || !size) break
    const start = at + id.length + size.length
    if (OPENED.has(id.raw)) {
      at = start
      continue
    }
    // Only what is opened may leave its length open.
    if (size.unknown) break
    const end = start + size.value
    // The last block can be cut short when the browser is stopped.
    if (end > bytes.length) break
    if (id.raw === EBML.timecodeScale) scale = uint(bytes, start, size.value)
    else if (id.raw === EBML.duration) {
      written = size.value === 8 ? data.getFloat64(start) : data.getFloat32(start)
    } else if (id.raw === EBML.trackType) {
      const type = uint(bytes, start, size.value)
      if (type === 1) hasVideo = true
      if (type === 2) hasAudio = true
    } else if (id.raw === EBML.timecode) cluster = uint(bytes, start, size.value)
    else if (id.raw === EBML.simpleBlock || id.raw === EBML.block) {
      const track = vint(bytes, start, 8)
      if (track && start + track.length + 2 <= end) {
        last = Math.max(last, cluster + data.getInt16(start + track.length))
      }
    }
    at = end
  }
  const longest = Math.max(last, Number.isFinite(written) ? written : 0)
  return { container: 'webm', hasAudio, hasVideo, seconds: (longest * scale) / 1e9 }
}

/* ------------------------------------------------------------------- Ogg */

function readOgg(bytes: Uint8Array): MediaFacts | null {
  if (ascii(bytes, 0, 4) !== 'OggS') return null
  const data = view(bytes)
  let hasAudio = false
  let hasVideo = false
  let rate = 48_000
  let skipped = 0
  let last = 0

  let at = 0
  while (at + 27 <= bytes.length && ascii(bytes, at, 4) === 'OggS') {
    const segments = bytes[at + 26]
    const start = at + 27 + segments
    if (start > bytes.length) break
    let size = 0
    for (let i = 0; i < segments; i++) size += bytes[at + 27 + i]
    if (start + size > bytes.length) break

    // The first page of every stream says what it is.
    if (bytes[at + 5] & 2) {
      if (ascii(bytes, start, 8) === 'OpusHead' && size >= 19) {
        hasAudio = true
        skipped = data.getUint16(start + 10, true)
      } else if (ascii(bytes, start, 7) === '\x01vorbis' && size >= 30) {
        hasAudio = true
        rate = data.getUint32(start + 12, true) || rate
      } else hasVideo = true
    }
    const position = data.getBigInt64(at + 6, true)
    if (position > 0n) last = Math.max(last, Number(position))
    at = start + size
  }
  return { container: 'ogg', hasAudio, hasVideo, seconds: Math.max(0, last - skipped) / rate }
}

/* ------------------------------------------------------------------- MP4 */

const MP4_OPENED = new Set(['moov', 'trak', 'mdia', 'mvex', 'moof', 'traf'])

function readMp4(bytes: Uint8Array): MediaFacts | null {
  if (bytes.length < 12 || ascii(bytes, 4, 4) !== 'ftyp') return null
  const data = view(bytes)
  const u32 = (at: number) => (at + 4 <= bytes.length ? data.getUint32(at) : 0)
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
  while (at + 8 <= bytes.length) {
    let size = u32(at)
    let start = at + 8
    if (size === 1 && at + 16 <= bytes.length) {
      size = Number(data.getBigUint64(at + 8))
      start = at + 16
    } else if (size === 0) size = bytes.length - at
    if (size < start - at) break
    const name = ascii(bytes, at + 4, 4)
    if (MP4_OPENED.has(name)) {
      at = start
      continue
    }
    const end = Math.min(at + size, bytes.length)
    const wide = bytes[start] === 1
    const flags = u32(start) & 0xffffff
    if (name === 'mvhd' || name === 'mdhd') {
      const scale = u32(start + (wide ? 20 : 12))
      const length = wide
        ? start + 32 <= bytes.length
          ? Number(data.getBigUint64(start + 24))
          : 0
        : u32(start + 16)
      if (name === 'mdhd') scales.set(track, scale)
      // All ones, or nothing, while the file is still being written.
      if (scale && length < 0xffffffff) seconds = Math.max(seconds, length / scale)
    } else if (name === 'tkhd') track = u32(start + (wide ? 20 : 12))
    else if (name === 'hdlr') {
      const kind = ascii(bytes, start + 8, 4)
      if (kind === 'soun') hasAudio = true
      if (kind === 'vide') hasVideo = true
    } else if (name === 'trex') defaults.set(u32(start + 4), u32(start + 12))
    else if (name === 'tfhd') {
      track = u32(start + 4)
      const before = (flags & 1 ? 8 : 0) + (flags & 2 ? 4 : 0)
      sample = flags & 8 ? u32(start + 8 + before) : (defaults.get(track) ?? 0)
    } else if (name === 'tfdt') {
      const from =
        wide && start + 12 <= bytes.length ? Number(data.getBigUint64(start + 4)) : u32(start + 4)
      reached.set(track, Math.max(from, reached.get(track) ?? 0))
    } else if (name === 'trun') {
      const count = u32(start + 4)
      let entry = start + 8 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0)
      const step = [0x100, 0x200, 0x400, 0x800].filter((flag) => flags & flag).length * 4
      let length = 0
      if (flags & 0x100) {
        for (let i = 0; i < count && entry + step <= end; i++, entry += step) length += u32(entry)
      } else length = count * sample
      const until = (reached.get(track) ?? 0) + length
      reached.set(track, until)
      const scale = scales.get(track)
      if (scale) seconds = Math.max(seconds, until / scale)
    }
    at += size
  }
  return { container: 'mp4', hasAudio, hasVideo, seconds }
}
