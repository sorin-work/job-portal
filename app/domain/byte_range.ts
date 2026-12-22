/**
 * The part of a file a player asks for. Safari plays nothing without it, and
 * the others need it to jump. One range only; anything else gets the whole
 * file (null). `bad` is a range outside the file.
 */
export function parseByteRange(
  header: string | null | undefined,
  size: number
): { start: number; end: number } | 'bad' | null {
  const match = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header?.trim() ?? '')
  if (!match || (!match[1] && !match[2])) return null
  if (!match[1]) {
    // "The last 500 bytes".
    const last = Number(match[2])
    return last === 0 || size === 0 ? 'bad' : { start: Math.max(0, size - last), end: size - 1 }
  }
  const start = Number(match[1])
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (match[2] && Number(match[2]) < start) return null
  return start >= size ? 'bad' : { start, end }
}
