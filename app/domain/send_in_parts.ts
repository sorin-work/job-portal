/**
 * Sends something large piece by piece and goes on where it stopped when the
 * connection comes back. The server knows best how much it has: every answer
 * says so, also the refusal of a part that came twice or out of order.
 */

/**
 * The server does not want it; the message is for the person. One that
 * passes, such as too many requests in an hour, is worth going on after a
 * while. After any other only a new start helps.
 */
export class PartRefused extends Error {
  constructor(
    message: string,
    readonly passes = false
  ) {
    super(message)
  }
}

/** The connection was gone for too long. What arrived stays there. */
export class ConnectionLost extends Error {}

/** Seconds to wait after each failure in a row, three minutes together. */
const WAITS = [1, 2, 4, 8, 15, 30, 30, 30, 60]

export async function sendInParts(options: {
  size: number
  /** How much the server has already. */
  received: number
  partBytes: number
  /** Sends a part and says how much the server has then. */
  send: (from: number, to: number) => Promise<number>
  /** Once all is there. It can happen twice, when only the answer got lost. */
  finish: () => Promise<void>
  wait: (seconds: number) => Promise<void>
  onProgress?: (received: number, waiting: boolean) => void
}): Promise<void> {
  const { size, partBytes, onProgress } = options
  let { received } = options
  let failures = 0
  for (;;) {
    const before = received
    try {
      if (received >= size) return await options.finish()
      received = await options.send(received, Math.min(received + partBytes, size))
    } catch (error) {
      if (error instanceof PartRefused || (error as Error | null)?.name === 'AbortError') {
        throw error
      }
    }
    if (received > before) {
      failures = 0
      onProgress?.(received, false)
      continue
    }
    if (failures >= WAITS.length) throw new ConnectionLost()
    onProgress?.(received, true)
    await options.wait(WAITS[failures])
    failures += 1
  }
}
