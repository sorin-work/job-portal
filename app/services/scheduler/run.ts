import { setTimeout as sleep } from 'node:timers/promises'
import logger from '@adonisjs/core/services/logger'
import { HANGING_MAX, RUN_MINUTES, SLOW_SECONDS } from '#domain/scheduler'
import { takeLock, type TaskLock } from '#services/scheduler/lock'
import { noteRound } from '#services/scheduler/rounds'
import type { Task } from '#services/scheduler/tasks'

/**
 * Runs the tasks in tasks.ts, each on its own: one that fails or hangs costs
 * the others nothing but time.
 */

export type Outcome =
  | { state: 'done'; result: any }
  /** Another process is at it. */
  | { state: 'busy' }
  /** It threw. */
  | { state: 'failed' }
  /** It did not come back in time, or did not before and was not started again. */
  | { state: 'hanging' }
  /** The database gave no answer, so that nobody knows whether it is free. */
  | { state: 'no_database' }

/** Runs of this process that were given up and have not come back since. */
const hanging = new Map<string, number>()

const secondsSince = (started: number) => Math.round((performance.now() - started) / 100) / 10

/**
 * Runs a task unless another process is at it. Does not throw. The signal
 * asks the task to stop soon; one that does not look at it runs to its end.
 */
export async function runTask(task: Task, stop?: AbortSignal): Promise<Outcome> {
  const entry = { task: task.name }
  if ((hanging.get(task.name) ?? 0) >= HANGING_MAX) {
    logger.error(entry, 'scheduler: a task was left out, restart this process: it hangs every time')
    return { state: 'hanging' }
  }

  const limitMs = (task.minutes ?? RUN_MINUTES) * 60_000
  let lock: TaskLock | null
  try {
    lock = await takeLock(task.name, limitMs)
  } catch (error) {
    logger.error({ ...entry, err: error }, 'scheduler: the database does not answer')
    return { state: 'no_database' }
  }
  if (!lock) {
    logger.info(entry, 'scheduler: another process is at this task')
    return { state: 'busy' }
  }

  const started = performance.now()
  const enough = new AbortController()
  const signals = [enough.signal, lock.lost, ...(stop ? [stop] : [])]
  lock.lost.addEventListener('abort', () =>
    logger.warn(entry, 'scheduler: lost the lock of a task, another process may start it as well')
  )
  const work = perform(task, AbortSignal.any(signals))
  const limit = new AbortController()
  const outcome = await Promise.race([
    work,
    sleep(limitMs, { state: 'hanging' } as const, { signal: limit.signal }).catch(() => work),
  ])
  limit.abort()

  const seconds = secondsSince(started)
  if (outcome.state === 'hanging') {
    logger.error({ ...entry, seconds }, 'scheduler: a task did not come back, its lock is given up')
    hanging.set(task.name, (hanging.get(task.name) ?? 0) + 1)
    void work.then(({ state }) => {
      hanging.set(task.name, hanging.get(task.name)! - 1)
      logger.warn({ ...entry, state, seconds: secondsSince(started) }, 'scheduler: it came back')
    })
    enough.abort()
  } else if (seconds >= SLOW_SECONDS) {
    logger.warn({ ...entry, seconds }, 'scheduler: a slow task')
  }
  await lock.release()
  return outcome
}

async function perform(task: Task, signal: AbortSignal): Promise<Outcome> {
  try {
    const result = await task.run(signal)
    const said = result && task.done ? [task.done(result)].flat() : []
    for (const line of said) if (line) logger.info({ task: task.name }, line)
    return { state: 'done', result }
  } catch (error) {
    logger.error({ task: task.name, err: error }, 'scheduler: a task failed')
    return { state: 'failed' }
  }
}

export type Round = {
  /** The names of the tasks that threw or hang. */
  failed: string[]
  /** False when it was broken off, by a signal to stop or for want of a database. */
  complete: boolean
}

/** All tasks once, one after the other. After a signal to stop none is started. */
export async function runRound(tasks: Task[], stop?: AbortSignal): Promise<Round> {
  const started = performance.now()
  const failed: string[] = []
  let busy = 0
  for (const task of tasks) {
    if (stop?.aborted) return { failed, complete: false }
    const { state } = await runTask(task, stop)
    if (state === 'no_database') return { failed, complete: false }
    if (state === 'busy') busy += 1
    if (state === 'failed' || state === 'hanging') failed.push(task.name)
  }
  logger.info({ seconds: secondsSince(started), failed, busy }, 'scheduler: round ended')
  return { failed, complete: true }
}

/** Round after round, until it is told to stop. */
export class Scheduler {
  #stop = new AbortController()
  #loop: Promise<void> | null = null

  constructor(
    private everyMinutes: number,
    private tasks: Task[]
  ) {}

  start() {
    this.#loop ??= this.#work()
  }

  /** Starts no further task, and waits for the one that is running. */
  async stop() {
    this.#stop.abort()
    await this.#loop
  }

  async #work() {
    const { signal } = this.#stop
    while (!signal.aborted) {
      const { failed, complete } = await runRound(this.tasks, signal)
      if (complete) {
        await noteRound(this.everyMinutes, failed).catch((error) =>
          logger.error({ err: error }, 'scheduler: could not write down that a round has ended')
        )
      }
      // Without a database not a whole pause: it is mostly back in a moment.
      const minutes = complete ? this.everyMinutes : Math.min(1, this.everyMinutes)
      await sleep(minutes * 60_000, null, { signal }).catch(() => {})
    }
  }
}
