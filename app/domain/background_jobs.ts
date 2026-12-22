/**
 * The rules of the background queue that need no database. How it works as a
 * whole is in docs/background-jobs.md.
 */

export type JobState = 'waiting' | 'running' | 'done' | 'failed'

/**
 * How long a claim holds without a sign of life. The features behind the jobs
 * count somebody as gone after 60 seconds with a beat every 15; this has to be
 * longer than both together, so that whoever takes a job over finds them free.
 */
export const CLAIM_SECONDS = 90
export const HEARTBEAT_SECONDS = 15

/** Finished jobs are only good for a look back. Failed ones can be tried again. */
export const KEEP_DONE_DAYS = 1
export const KEEP_FAILED_DAYS = 14

/** A queue that does nothing for this long while work is due is stuck. */
export const STUCK_MINUTES = 10

/** Minutes until the next try, or null when `attempt` was the last one. */
export function pauseAfter(retryAfter: number[], attempt: number): number | null {
  return retryAfter[attempt - 1] ?? null
}

const OWN_ADDRESSES = [
  /^(127|10)(\.\d+){3}$/,
  /^(192\.168|169\.254)(\.\d+){2}$/,
  /^172\.(1[6-9]|2\d|3[01])(\.\d+){2}$/,
  /^\[(::1|f[cd]|fe80:)/,
  /\.(local|localhost|internal|lan|home\.arpa)$/,
]

/** Whether a model runs on this machine or in this network, as far as its address says. */
export function isOwnMachine(baseUrl: string): boolean {
  if (!URL.canParse(baseUrl)) return true
  const host = new URL(baseUrl).hostname
  const named = host.includes('.') || host.startsWith('[')
  return !named || OWN_ADDRESSES.some((pattern) => pattern.test(host))
}

/**
 * How many jobs may ask one connection at the same time. A model on one's own
 * machine answers one question at a time and gets slower for everybody with
 * more; a service takes a few.
 */
export function connectionLimit(baseUrl: string, setting?: number): number {
  if (setting && setting >= 1) return Math.floor(setting)
  return isOwnMachine(baseUrl) ? 1 : 3
}

/** A name or a number, never a sentence. */
const LABEL = /^[\w-]{1,40}$/

/**
 * What went wrong, for the database and the admin page: names and codes, such
 * as "E_MAIL_TRANSPORT_ERROR EENVELOPE 550". Never the message, because mail
 * servers put the address into it and databases the values.
 */
export function describeError(error: unknown): string {
  const labels: string[] = []
  let current = error
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const { name, code, reason, responseCode, httpStatus } = current as unknown as Record<
      string,
      unknown
    >
    // The code says it better than the name of the class.
    for (const label of [code ?? name, reason, responseCode, httpStatus]) {
      if (typeof label !== 'string' && typeof label !== 'number') continue
      const text = String(label)
      if (LABEL.test(text) && !labels.includes(text)) labels.push(text)
    }
    current = current.cause
  }
  return labels.join(' ').slice(0, 200) || 'Error'
}
