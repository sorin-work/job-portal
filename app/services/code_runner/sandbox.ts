import { request } from 'node:http'
import { OUTCOMES, type Outcome } from '#domain/coding'
import { RunnerUnavailable, type CodeJob, type CodeRunner } from '#services/code_runner/runner'

const READY_TIMEOUT_MS = 2000
/**
 * Waiting in line (30 s) and one job (60 s) at the longest, see
 * docker/code-runner/server.mjs, and a little more.
 */
const RUN_TIMEOUT_MS = 100_000
const MAX_ANSWER_BYTES = 32 * 1024 * 1024

/**
 * The runner in docker/code-runner. It has no network at all, so it is spoken
 * to through a socket file in a folder that both containers see.
 */
export default class SandboxRunner implements CodeRunner {
  readonly name = 'sandbox'
  #socket: string

  constructor(options: { socket: string }) {
    this.#socket = options.socket
  }

  async ready() {
    try {
      const { status } = await this.#ask('GET', '/health', null, READY_TIMEOUT_MS)
      return status === 200
    } catch {
      return false
    }
  }

  async run({ language, code, inputs, timeoutMs }: CodeJob): Promise<Outcome[]> {
    const body = JSON.stringify({ language, code, inputs, timeoutMs })
    const answer = await this.#ask('POST', '/run', body, RUN_TIMEOUT_MS)
    if (answer.status === 503) throw new RunnerUnavailable('the runner is busy', false)
    if (answer.status !== 200) {
      throw new RunnerUnavailable(`the runner answered with ${answer.status}`, true)
    }
    const results = parseResults(answer.text)
    if (results?.length !== inputs.length) {
      throw new RunnerUnavailable('the answer of the runner makes no sense', true)
    }
    return results
  }

  /** `fetch` cannot use a socket file without another dependency. */
  #ask(method: string, path: string, body: string | null, timeoutMs: number) {
    return new Promise<{ status: number; text: string }>((resolve, reject) => {
      let sent = false
      const fail = (error: Error) => reject(new RunnerUnavailable(error.message, sent))
      const call = request(
        {
          socketPath: this.#socket,
          method,
          path,
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
        },
        (response) => {
          const chunks: Buffer[] = []
          let size = 0
          response.on('data', (chunk: Buffer) => {
            size += chunk.length
            if (size > MAX_ANSWER_BYTES) response.destroy(new Error('the answer is too large'))
            else chunks.push(chunk)
          })
          response.on('error', fail)
          response.on('end', () =>
            resolve({
              status: response.statusCode ?? 0,
              text: Buffer.concat(chunks).toString('utf8'),
            })
          )
        }
      )
      call.on('socket', (socket) => socket.once('connect', () => (sent = true)))
      call.on('error', fail)
      call.end(body ?? undefined)
    })
  }
}

function parseResults(text: string): Outcome[] | null {
  let results: unknown
  try {
    results = JSON.parse(text)?.results
  } catch {
    return null
  }
  if (!Array.isArray(results)) return null
  const outcomes = results.map((item) => ({
    status: item?.status,
    stdout: item?.stdout,
    stderr: item?.stderr,
    ms: item?.ms,
  }))
  const fine = outcomes.every(
    (item) =>
      OUTCOMES.includes(item.status) &&
      typeof item.stdout === 'string' &&
      typeof item.stderr === 'string' &&
      Number.isFinite(item.ms)
  )
  return fine ? outcomes : null
}
