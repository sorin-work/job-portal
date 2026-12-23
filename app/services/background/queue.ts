import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { LlmPurpose } from '#domain/llm'
import {
  KEEP_DONE_DAYS,
  KEEP_FAILED_DAYS,
  STUCK_MINUTES,
  type JobState,
} from '#domain/background_jobs'
import type { JobKind } from '#services/background/kinds'

/**
 * The queue: one table of things to do. Features define a kind of job next to
 * the code that does the work, name it in kinds.ts, and add jobs; worker.ts
 * runs them. docs/background-jobs.md shows how to add a kind.
 */

export type JobRun = {
  /** The same at every try, and different from every other job there ever was. */
  reference: string
  /** 1 for the first try. */
  attempt: number
}

/** Jobs that share a limit, and how many of them may run at once. */
export type Lane = { name: string; limit: number }

export type JobOptions<Payload> = {
  /**
   * Minutes to wait before each further try after an error; [] for a single
   * one. A worker that dies counts as a try as well.
   */
  retryAfter: number[]
  /**
   * For jobs that ask a language model: they share the limit of whatever
   * connection the purpose has when they start.
   */
  purpose?: LlmPurpose
  /** Instead of a purpose: a limit that only the kinds with this name share. */
  lane?: Lane
  /**
   * Does the work. Has to cope with a record that is gone, by just returning,
   * and with a second run, because a worker can die after the work and before
   * it says so. What it throws is retried.
   */
  run: (payload: Payload, job: JobRun) => Promise<unknown>
}

export type AddOptions = {
  /** The transaction the job belongs to. Without its commit there is no job. */
  client?: TransactionClientContract
  /** Whose data this is about; the job goes when the account goes. */
  userId?: number | null
  /** While a job with this key is waiting or running, another one is not added. */
  key?: string
  /** `low` lets everything go first that somebody is waiting for. */
  priority?: 'normal' | 'low'
}

const LOW = -1

export type JobDefinition<Payload = any> = JobOptions<Payload> & {
  kind: JobKind
  /** False when a job with the same key is there already. */
  add: (payload: Payload, options?: AddOptions) => Promise<boolean>
}

export function defineJob<Payload extends object>(
  kind: JobKind,
  options: JobOptions<Payload>
): JobDefinition<Payload> {
  return { ...options, kind, add: (payload, how) => addJob(kind, payload, how) }
}

async function addJob(kind: JobKind, payload: object, options: AddOptions = {}) {
  const now = new Date()
  const { rows } = await (options.client ?? db).rawQuery(
    `INSERT INTO background_jobs
       (kind, payload, key, user_id, priority, run_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (key) WHERE status IN ('waiting', 'running') DO NOTHING
     RETURNING id`,
    [
      kind,
      JSON.stringify(payload),
      options.key ?? null,
      options.userId ?? null,
      options.priority === 'low' ? LOW : 0,
      now,
      now,
      now,
    ] as any[]
  )
  return rows.length > 0
}

/**
 * For pages that wait for a job: whether one with this key is still to come.
 * Null when it is over or never was; the feature's own record says how it went.
 */
export async function underway(key: string): Promise<'waiting' | 'running' | null> {
  const row = await db
    .from('background_jobs')
    .where('key', key)
    .whereIn('status', ['waiting', 'running'])
    .select('status')
    .first()
  return row?.status ?? null
}

/** Has a job that waits for its next try run now. */
export async function bringForward(key: string, trx: TransactionClientContract) {
  await trx.from('background_jobs').where({ key, status: 'waiting' }).update({ run_at: new Date() })
}

/**
 * Forgets the jobs of a kind that were added with low priority and have not
 * started; with `payload`, only those that have these values in theirs.
 */
export async function dropLowPriority(kind: JobKind, payload: object = {}) {
  await db
    .from('background_jobs')
    .where({ kind, status: 'waiting' })
    .where('priority', '<', 0)
    .whereRaw('payload::jsonb @> ?::jsonb', [JSON.stringify(payload)])
    .delete()
}

/** Part of deleting an account. */
export async function forgetJobsOf(userId: number, trx: TransactionClientContract) {
  await trx.from('background_jobs').where('user_id', userId).delete()
}

/** The worker calls this every hour. */
export async function forgetOldJobs(now = DateTime.now()) {
  const old = (status: JobState, days: number) =>
    db
      .from('background_jobs')
      .where('status', status)
      .where('updated_at', '<', now.minus({ days }).toJSDate())
      .delete()
  await old('done', KEEP_DONE_DAYS)
  await old('failed', KEEP_FAILED_DAYS)
}

/**
 * True when work has been due for a while and nobody did anything, not even
 * give a sign of life: no worker is running.
 */
export async function isStuck(now = DateTime.now()): Promise<boolean> {
  const since = now.minus({ minutes: STUCK_MINUTES }).toJSDate()
  const { rows } = await db.rawQuery(
    `SELECT EXISTS (SELECT 1 FROM background_jobs WHERE status = 'waiting' AND run_at < :since)
        AND NOT EXISTS (SELECT 1 FROM background_jobs WHERE status <> 'waiting' AND updated_at > :since)
        AS stuck`,
    { since: since as any }
  )
  return rows[0].stuck
}

/**
 * Failed jobs start over, all of them or one. They lose their key, because
 * there may be a newer job with it by now. Returns how many.
 */
export async function retryFailed(id?: number): Promise<number> {
  const now = new Date()
  const query = db.from('background_jobs').where('status', 'failed')
  if (id !== undefined) query.where('id', id)
  const rows = await query.update(
    { status: 'waiting', attempts: 0, key: null, run_at: now, updated_at: now },
    ['id']
  )
  return rows.length
}

export type FailedJob = {
  id: number
  kind: JobKind
  /** Which email, for a job that sends one. */
  mail: string | null
  attempts: number
  error: string | null
  failedAt: string
}

const FAILED_SHOWN = 100

/** For the admin page: how much of what there is, and what has failed. Nobody's data. */
export async function queueOverview() {
  const counts = await db
    .from('background_jobs')
    .whereNot('status', 'done')
    .groupBy('kind', 'status')
    .orderBy('kind')
    .select('kind', 'status')
    .count('* as total')
  const failed = await db
    .from('background_jobs')
    .where('status', 'failed')
    .orderBy('updated_at', 'desc')
    .orderBy('id', 'desc')
    .limit(FAILED_SHOWN)
    .select('id', 'kind', 'attempts', 'last_error', 'updated_at')
    .select(db.raw(`payload->>'mail' AS mail`))
  return {
    counts: counts.map((row) => ({
      kind: row.kind as JobKind,
      status: row.status as JobState,
      total: Number(row.total),
    })),
    failed: failed.map((row): FailedJob => ({
      id: Number(row.id),
      kind: row.kind,
      mail: row.mail,
      attempts: row.attempts,
      error: row.last_error,
      failedAt: row.updated_at.toISOString(),
    })),
    stuck: await isStuck(),
  }
}
