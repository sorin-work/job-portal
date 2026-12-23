import { mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import ExpireJobs from '../../commands/expire_jobs.js'
import IdentityRefresh from '../../commands/identity_refresh.js'
import SendAlerts from '../../commands/send_alerts.js'
import { storageRoot } from '#services/cv_storage'
import { deleteUnknownMedia } from '#services/media_storage'
import { takeLock } from '#services/scheduler/lock'
import { noteRound, schedulerOverview } from '#services/scheduler/rounds'
import { runRound, runTask, Scheduler, type Outcome } from '#services/scheduler/run'
import { TASKS, type Task } from '#services/scheduler/tasks'
import { createUser } from '#tests/helpers'

/** A task that runs until it is let go. */
function held(name: string, more: Partial<Task> = {}) {
  let letGo = () => {}
  let begun = () => {}
  let runs = 0
  const end = new Promise<void>((resolve) => (letGo = resolve))
  const running = new Promise<void>((resolve) => (begun = resolve))
  let signal: AbortSignal | undefined
  const task: Task = {
    name,
    run: async (given) => {
      runs += 1
      signal = given
      begun()
      await end
      return runs
    },
    ...more,
  }
  return { task, running, letGo, runs: () => runs, signal: () => signal! }
}

const stateOf = async (outcome: Promise<Outcome>) => {
  const { state } = await outcome
  return state
}

/** The connections that hold a lock for this task, as the server sees them. */
const holders = (task: string) =>
  db.from('pg_stat_activity').where('application_name', `scheduler ${task}`).select('pid')

async function until(condition: () => Promise<boolean> | boolean) {
  for (let tries = 0; !(await condition()); tries++) {
    if (tries > 200) throw new Error('waited in vain')
    await sleep(25)
  }
}

test.group('Scheduler: one task', () => {
  test('one that is running somewhere else is left out, without waiting', async ({ assert }) => {
    const slow = held('probe:slow')
    const first = runTask(slow.task)
    await slow.running
    assert.deepEqual(await runTask(slow.task), { state: 'busy' })
    // Another task is not concerned.
    assert.deepEqual(await runTask({ name: 'probe:other', run: async () => 3 }), {
      state: 'done',
      result: 3,
    })
    slow.letGo()
    assert.deepEqual(await first, { state: 'done', result: 1 })
    assert.equal(slow.runs(), 1)

    assert.equal(await stateOf(runTask(slow.task)), 'done')
    assert.lengthOf(await holders('probe:slow'), 0)
  })

  test('its lock takes nothing from the pool, and no transaction stays open', async ({
    assert,
  }) => {
    const slow = held('probe:pool')
    const pool = db.manager.get(db.primaryConnectionName)!.connection!.pool!
    await until(() => pool.numUsed() === 0)
    const first = runTask(slow.task)
    await slow.running
    assert.equal(pool.numUsed(), 0)
    const [holder] = await db
      .from('pg_stat_activity')
      .where('application_name', 'scheduler probe:pool')
      .select('state', 'xact_start')
    assert.deepEqual({ ...holder }, { state: 'idle', xact_start: null })
    slow.letGo()
    await first
  })

  test('frees the lock when it fails', async ({ assert }) => {
    const broken: Task = {
      name: 'probe:broken',
      run: async () => {
        throw new Error('no')
      },
    }
    assert.deepEqual(await runTask(broken), { state: 'failed' })
    const lock = await takeLock('probe:broken', 1000)
    assert.isNotNull(lock)
    await lock!.release()
  })

  test('one that throws before its first await is a failure like others', async ({ assert }) => {
    const run = () => {
      throw new Error('at once')
    }
    assert.deepEqual(await runTask({ name: 'probe:sync', run }), { state: 'failed' })
  })

  test('when the connection is lost the task hears of it, and another may start', async ({
    assert,
  }) => {
    const slow = held('probe:lost')
    const first = runTask(slow.task)
    await slow.running
    assert.isFalse(slow.signal().aborted)
    const [{ pid }] = await holders('probe:lost')
    await db.rawQuery('SELECT pg_terminate_backend(?)', [pid])
    await until(() => slow.signal().aborted)

    const lock = await takeLock('probe:lost', 1000)
    assert.isNotNull(lock)
    await lock!.release()
    slow.letGo()
    assert.equal(await stateOf(first), 'done')
  })

  test('one that hangs loses its lock, and is not started for ever', async ({ assert }) => {
    // 60 milliseconds.
    const stuck = held('probe:stuck', { minutes: 0.001 })
    assert.deepEqual(await runTask(stuck.task), { state: 'hanging' })
    assert.isTrue(stuck.signal().aborted)
    assert.lengthOf(await holders('probe:stuck'), 0)

    await runTask(stuck.task)
    await runTask(stuck.task)
    assert.equal(stuck.runs(), 3)
    assert.deepEqual(await runTask(stuck.task), { state: 'hanging' })
    assert.equal(stuck.runs(), 3)

    // They come back after all: it gets another chance.
    stuck.letGo()
    await sleep(20)
    assert.equal(await stateOf(runTask(stuck.task)), 'done')
  })

  test('the server ends a lock whose process no longer answers', async ({ assert }) => {
    const lock = await takeLock('probe:frozen', 5000)
    const [{ pid }] = await holders('probe:frozen')
    const { rows } = await db.rawQuery(
      `SELECT count(*)::int AS held FROM pg_locks WHERE pid = ? AND locktype = 'advisory' AND granted`,
      [pid]
    )
    assert.equal(rows[0].held, 1)
    await lock!.release()

    // A minute after the limit; here that is over at once.
    const frozen = await takeLock('probe:frozen', -59_800)
    await until(() => frozen!.lost.aborted)
    const next = await takeLock('probe:frozen', 5000)
    assert.isNotNull(next)
    await next!.release()
    await frozen!.release()
  })
})

test.group('Scheduler: rounds', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('one task that fails does not stop those after it', async ({ assert }) => {
    const done: string[] = []
    const probe = (name: string, fails = false): Task => ({
      name,
      run: async () => {
        done.push(name)
        if (fails) throw new Error('no')
      },
    })
    const tasks = [probe('probe:a'), probe('probe:b', true), probe('probe:c')]
    assert.deepEqual(await runRound(tasks), { failed: ['probe:b'], complete: true })
    assert.deepEqual(done, ['probe:a', 'probe:b', 'probe:c'])
  })

  test('done() is only asked when there was something, and may answer a list', async ({
    assert,
  }) => {
    const asked: unknown[] = []
    const probe = (result: unknown): Task => ({
      name: 'probe:said',
      run: async () => result,
      done: (given) => {
        asked.push(given)
        return [false, 0, 'something']
      },
    })
    for (const result of [0, undefined, false, 2, { a: 0 }]) await runTask(probe(result))
    assert.deepEqual(asked, [2, { a: 0 }])
  })

  test('a signal to stop lets the task finish and starts no other', async ({ assert }) => {
    const first = held('probe:first')
    const second = held('probe:second')
    const scheduler = new Scheduler(15, [first.task, second.task])
    scheduler.start()
    await first.running
    let stopped = false
    const stopping = scheduler.stop().then(() => (stopped = true))
    assert.isTrue(first.signal().aborted)
    await sleep(50)
    assert.isFalse(stopped)
    first.letGo()
    await stopping
    assert.equal(second.runs(), 0)
    // It was not a whole round.
    assert.deepInclude(await schedulerOverview(), { lastRound: null })
  })

  test('writes down that a round has ended, and stops in the pause at once', async ({ assert }) => {
    const broken: Task = {
      name: 'probe:broken',
      run: async () => {
        throw new Error('no')
      },
    }
    const scheduler = new Scheduler(15, [broken])
    scheduler.start()
    await until(async () => {
      const { lastRound } = await schedulerOverview()
      return lastRound !== null
    })
    await scheduler.stop()
    assert.deepEqual(await schedulerOverview(), {
      lastRound: 'less than a minute ago',
      quiet: false,
      failed: ['probe:broken'],
    })
    const later = new Date(Date.now() + 61 * 60_000)
    assert.deepInclude(await schedulerOverview(later), { lastRound: '61 minutes ago', quiet: true })
    // Written over by the next one.
    await noteRound(15, [], later)
    assert.deepInclude(await schedulerOverview(later), { failed: [], quiet: false })
  })

  test('the page for admins says how the scheduler is', async ({ client }) => {
    const admin = await createUser({ role: 'admin' })
    const never = await client.get('/admin/background').withInertia().loginAs(admin)
    never.assertInertiaPropsContains({ scheduler: { lastRound: null, quiet: true, failed: [] } })
    await noteRound(15, ['alerts:send'], new Date(Date.now() - 4.5 * 60_000))
    const page = await client.get('/admin/background').withInertia().loginAs(admin)
    page.assertInertiaPropsContains({
      scheduler: { lastRound: '4 minutes ago', quiet: false, failed: ['alerts:send'] },
    })
  })
})

test.group('Scheduler: the list', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => mail.restore())

  test('every task has a name of its own', ({ assert }) => {
    const names = TASKS.map(({ name }) => name)
    assert.deepEqual([...new Set(names)], names)
    for (const name of names) assert.match(name, /^[a-z_]+:[a-z_]+$/)
  })

  test('what goes on with the work of another task comes after it', ({ assert }) => {
    const at = (name: string) => {
      const index = TASKS.findIndex((task) => task.name === name)
      assert.notEqual(index, -1, name)
      return index
    }
    for (const [first, second] of [
      ['interviews:close', 'interviews:score'],
      ['talks:release_absent', 'talks:remind'],
      ['exercises:close', 'exercises:check'],
      ['offers:expire_and_remind', 'signings:refresh'],
      ['payments:upkeep', 'ledger:watch'],
      ['notifications:summarise', 'notifications:delete_old'],
    ])
      assert.isBelow(at(first), at(second), `${first} before ${second}`)
    assert.equal(at('queue:watch'), TASKS.length - 1)
  })

  test('all of them run', async ({ assert }) => {
    mail.fake()
    assert.deepEqual(await runRound(TASKS), { failed: [], complete: true })
  }).timeout(60_000)
})

test.group('Scheduler: many files', () => {
  test('files without a row are looked up in parts', async ({ assert }) => {
    const old = new Date(Date.now() - 2 * 86_400_000)
    await mkdir(join(storageRoot(), 'videos'), { recursive: true })
    const keys = Array.from({ length: 1005 }, () => `videos/${crypto.randomUUID()}.webm`)
    for (const key of keys) {
      await writeFile(join(storageRoot(), key), '')
      await utimes(join(storageRoot(), key), old, old)
    }
    const kept = new Set(keys.slice(0, 2))
    const parts: number[] = []
    const deleted = await deleteUnknownMedia(
      'videos',
      new Date(Date.now() - 86_400_000),
      (some) => {
        parts.push(some.length)
        return Promise.resolve(some.filter((key) => kept.has(key)))
      }
    )
    assert.equal(deleted, 1003)
    assert.deepEqual(parts, [1000, 5])
    for (const key of kept) await rm(join(storageRoot(), key))
  })
})

test.group('Scheduler: by hand', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('the commands do their task and say so', async () => {
    const expire = await ace.create(ExpireJobs, [])
    await expire.exec()
    expire.assertSucceeded()
    expire.assertLogMatches(/0 adverts expired/)
    const alerts = await ace.create(SendAlerts, [])
    await alerts.exec()
    alerts.assertLogMatches(/0 alert emails queued/)
    const identity = await ace.create(IdentityRefresh, [])
    await identity.exec()
    identity.assertLogMatches(/0 identity checks asked about/)
    identity.assertLogMatches(/0 identity sessions deleted at the provider/)
  })

  test('they say when another process is at it, which is no error', async () => {
    for (const [task, Command] of [
      ['jobs:expire', ExpireJobs],
      ['alerts:send', SendAlerts],
      ['identity:redact', IdentityRefresh],
    ] as const) {
      const lock = await takeLock(task, 60_000)
      const command = await ace.create(Command as typeof ExpireJobs, [])
      await command.exec()
      command.assertSucceeded()
      command.assertLogMatches(new RegExp(`${task}: another process is doing this right now`))
      await lock!.release()
    }
  })
})
