import { setTimeout as sleep } from 'node:timers/promises'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import type { LlmPurpose } from '#domain/llm'
import {
  CLAIM_SECONDS,
  HEARTBEAT_SECONDS,
  connectionLimit,
  describeError,
  pauseAfter,
} from '#domain/background_jobs'
import { loadKinds, type JobKind } from '#services/background/kinds'
import { forgetOldJobs, type JobDefinition } from '#services/background/queue'
import { connectionFor } from '#services/llm/connections'

/**
 * Takes jobs from the table and runs them. Any number of workers can do that
 * at once, in any number of processes.
 */

const POLL_MS = 1000
/** How long to wait when the database does not answer or has no table yet. */
const POLL_MAX_MS = 60_000
const CLEANUP_MS = 60 * 60_000
/** Jobs without a model that one worker runs at once. Those with one have lanes. */
const QUICK_SLOTS = 4
/** How long a stopping worker waits for what it has begun. */
const GRACE_MS = 20_000

type Claimed = {
  id: number
  payload: any
  attempt: number
  token: string
  reference: string
  definition: JobDefinition
}

export type JobResult = {
  kind: JobKind
  state: 'done' | 'retry' | 'failed' | 'lost'
  /** What `run` returned. */
  result?: unknown
}

/** Jobs that ask the same connection, and how many of them may do so at once. */
type Lane = { name: string; limit: number }

async function laneFor(purpose: LlmPurpose): Promise<Lane> {
  const target = await connectionFor(purpose)
  // Without a model the jobs find out by themselves, and at once.
  if (!target) return { name: 'llm:none', limit: 1 }
  return {
    name: `llm:${target.id}`,
    limit: connectionLimit(target.baseUrl, env.get('LLM_PARALLEL')),
  }
}

/** Our advisory locks; the other half of the key is the lane. */
const LOCKS = 39

/** Waiting and due, or left behind by a worker that died. */
const DUE = `((status = 'waiting' AND run_at <= :now) OR (status = 'running' AND claimed_until < :now))`

/** Which of these kinds have something to do. One cheap query while there is nothing. */
async function dueKinds(definitions: JobDefinition[], now: Date) {
  const { rows } = await db.rawQuery(
    `SELECT DISTINCT kind FROM background_jobs WHERE status IN ('waiting', 'running') AND ${DUE}`,
    { now: now as any }
  )
  const due = new Set(rows.map((row: { kind: string }) => row.kind))
  return definitions.filter(({ kind }) => due.has(kind))
}

/**
 * Takes up to `limit` jobs. SKIP LOCKED keeps two workers from taking the same
 * one. In a lane the count has to be right as well, so there they take turns.
 */
async function claim(
  definitions: JobDefinition[],
  limit: number,
  now: Date,
  lane?: Lane
): Promise<Claimed[]> {
  const rows = await db.transaction(async (trx) => {
    let free = limit
    if (lane) {
      await trx.rawQuery('SELECT pg_advisory_xact_lock(?, hashtext(?))', [LOCKS, lane.name])
      const busy = await trx
        .from('background_jobs')
        .where({ lane: lane.name, status: 'running' })
        .where('claimed_until', '>=', now)
        .count('* as total')
        .first()
      free = Math.min(free, lane.limit - Number(busy.total))
    }
    if (free <= 0) return []
    const claimed = await trx.rawQuery(
      `WITH due AS (
         SELECT id FROM background_jobs
         WHERE status IN ('waiting', 'running') AND kind = ANY(:kinds) AND ${DUE}
         ORDER BY priority DESC, run_at, id
         LIMIT :free
         FOR UPDATE SKIP LOCKED
       )
       UPDATE background_jobs AS job
       SET status = 'running', attempts = job.attempts + 1, claim_token = gen_random_uuid(),
           claimed_until = :until, lane = :lane, updated_at = :now
       FROM due WHERE job.id = due.id
       RETURNING job.id, job.kind, job.payload, job.attempts, job.claim_token, job.created_at`,
      {
        kinds: definitions.map(({ kind }) => kind),
        free,
        now,
        until: new Date(now.getTime() + CLAIM_SECONDS * 1000),
        lane: lane?.name ?? null,
      } as any
    )
    return claimed.rows
  })
  return rows.map((row: any) => ({
    id: Number(row.id),
    payload: row.payload,
    attempt: row.attempts,
    token: row.claim_token,
    reference: `${row.id}-${row.created_at.getTime().toString(36)}`,
    definition: definitions.find(({ kind }) => kind === row.kind)!,
  }))
}

/** Changes a job as long as it is still ours. False when it is not, or gone. */
async function change(job: Claimed, columns: Record<string, unknown>) {
  const rows = await db
    .from('background_jobs')
    .where({ id: job.id, claim_token: job.token })
    .update({ ...columns, updated_at: new Date() }, ['id'])
  return rows.length > 0
}

/**
 * Writes down how it ended. Tried a few times, because work that is done and
 * not marked is done again: for an email that means twice.
 */
async function settle(job: Claimed, columns: Record<string, unknown>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await change(job, { claim_token: null, claimed_until: null, lane: null, ...columns })
    } catch (error) {
      if (attempt >= 4) throw error
      await sleep(attempt * 500)
    }
  }
}

async function run(job: Claimed): Promise<JobResult> {
  const { definition } = job
  const { kind, retryAfter } = definition
  const entry = { job: job.id, kind, attempt: job.attempt }
  const fail = async (reason: string) => {
    logger.error({ ...entry, reason }, 'background job failed for good')
    return (await settle(job, { status: 'failed', last_error: reason })) ? 'failed' : 'lost'
  }

  // Its last try took the worker down with it, or a deploy came in between.
  if (job.attempt > retryAfter.length + 1) return { kind, state: await fail('worker_stopped') }

  const heartbeat = setInterval(() => {
    change(job, { claimed_until: new Date(Date.now() + CLAIM_SECONDS * 1000) }).catch((error) =>
      logger.warn({ ...entry, reason: describeError(error) }, 'background job: no heartbeat')
    )
  }, HEARTBEAT_SECONDS * 1000)

  const started = performance.now()
  try {
    const result = await definition.run(job.payload, {
      reference: job.reference,
      attempt: job.attempt,
    })
    const mine = await settle(job, { status: 'done', payload: null, last_error: null })
    logger.info({ ...entry, durationMs: Math.round(performance.now() - started) }, 'background job')
    return { kind, state: mine ? 'done' : 'lost', result }
  } catch (error) {
    const reason = describeError(error)
    const pause = pauseAfter(retryAfter, job.attempt)
    if (pause === null) return { kind, state: await fail(reason) }
    logger.warn({ ...entry, reason, minutes: pause }, 'background job failed, will be tried again')
    const mine = await settle(job, {
      status: 'waiting',
      last_error: reason,
      run_at: DateTime.now().plus({ minutes: pause }).toJSDate(),
    })
    return { kind, state: mine ? 'retry' : 'lost' }
  } finally {
    clearInterval(heartbeat)
  }
}

/** The kinds that are due, by what limits them. */
async function lanesOf(definitions: JobDefinition[]) {
  const lanes = new Map<string, { lane: Lane; definitions: JobDefinition[] }>()
  for (const definition of definitions) {
    if (!definition.purpose) continue
    const lane = await laneFor(definition.purpose)
    const found = lanes.get(lane.name) ?? { lane, definitions: [] }
    found.definitions.push(definition)
    lanes.set(lane.name, found)
  }
  return [...lanes.values()]
}

const isQuick = ({ purpose }: JobDefinition) => !purpose

export class Worker {
  #definitions: JobDefinition[] | undefined
  #running = new Map<Claimed, Promise<void>>()
  #stopping = false
  #loop: Promise<void> | null = null
  #wake = () => {}
  #cleanedAt = 0

  constructor(definitions?: JobDefinition[]) {
    this.#definitions = definitions
  }

  start() {
    this.#loop ??= this.#work()
  }

  /**
   * Takes nothing new and waits for what has begun. What takes too long is
   * left to its claim, which runs out; another worker then starts it again.
   * That was not the job's fault, so the try does not count. Returns how many
   * jobs are left like that.
   */
  async stop(graceMs = GRACE_MS): Promise<number> {
    this.#stopping = true
    this.#wake()
    await this.#loop
    const patience = new AbortController()
    await Promise.race([
      Promise.all(this.#running.values()),
      sleep(graceMs, null, { signal: patience.signal }).catch(() => {}),
    ])
    patience.abort()
    for (const job of this.#running.keys()) {
      await change(job, { attempts: job.attempt - 1 })
      logger.warn({ job: job.id, kind: job.definition.kind }, 'background job left for later')
    }
    return this.#running.size
  }

  async #work() {
    let pause = POLL_MS
    while (!this.#stopping) {
      try {
        await this.#fill()
        if (Date.now() - this.#cleanedAt > CLEANUP_MS) {
          await forgetOldJobs()
          this.#cleanedAt = Date.now()
        }
        pause = POLL_MS
      } catch (error) {
        pause = Math.min(pause * 2, POLL_MAX_MS)
        logger.error({ err: error, retryInMs: pause }, 'background jobs: cannot read the queue')
      }
      if (this.#stopping) break
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, pause)
        this.#wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    }
  }

  async #fill() {
    this.#definitions ??= await loadKinds()
    const now = new Date()
    const due = await dueKinds(this.#definitions, now)
    if (!due.length) return

    const quick = due.filter(isQuick)
    const busy = [...this.#running.keys()].filter((job) => isQuick(job.definition)).length
    if (quick.length && busy < QUICK_SLOTS) this.#begin(await claim(quick, QUICK_SLOTS - busy, now))

    for (const { lane, definitions } of await lanesOf(due)) {
      this.#begin(await claim(definitions, lane.limit, now, lane))
    }
  }

  #begin(jobs: Claimed[]) {
    for (const job of jobs) {
      const work = run(job)
        .then(() => {})
        // Only when the end could not be written down. The claim runs out.
        .catch((error) => logger.error({ err: error, job: job.id }, 'background job: lost track'))
        .finally(() => {
          this.#running.delete(job)
          this.#wake()
        })
      this.#running.set(job, work)
    }
  }
}

/** Runs a worker in this process until the process is asked to stop. */
export function startWorker() {
  const worker = new Worker()
  worker.start()
  app.terminating(async () => {
    const left = await worker.stop()
    // An open request to a model would keep the process alive for minutes.
    if (left) setTimeout(() => process.exit(), 2000).unref()
  })
}

/**
 * Runs what is due at `now`, one job after the other, until nothing is left.
 * For tests, through `drainJobs()` in tests/helpers.ts.
 */
export async function workOff(now = new Date(), definitions?: JobDefinition[]) {
  const all = definitions ?? (await loadKinds())
  const results: JobResult[] = []
  for (;;) {
    const due = await dueKinds(all, now)
    let [job] = await claim(due.filter(isQuick), 1, now)
    for (const { lane, definitions: inLane } of job ? [] : await lanesOf(due)) {
      ;[job] = await claim(inLane, 1, now, lane)
      if (job) break
    }
    if (!job) return results
    results.push(await run(job))
  }
}
