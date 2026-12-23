import { setTimeout as sleep } from 'node:timers/promises'
import db from '@adonisjs/lucid/services/db'

/**
 * One process at a time does a task of the scheduler. An advisory lock belongs
 * to a connection and ends with it, so each lock has a connection of its own,
 * outside of the pool: the pool would give every query another one, and hand
 * the lock on to a stranger. There is nothing to clean up after a process that
 * died, because its connections die with it.
 */

/** Our advisory locks; the other half of the key is the task. 39 and 41 are taken. */
const LOCKS = 2

/** How long to wait for a connection, and for it to close. */
const PATIENCE_MS = 30_000

/** What is used of a connection of `pg`, which comes without types. */
type Connection = {
  query: (text: string, values: unknown[]) => Promise<{ rows: any[] }>
  end: () => Promise<void>
  on: (event: 'error' | 'end', listener: () => void) => void
}

export type TaskLock = {
  /** Aborted when the connection is lost, and the lock with it. */
  lost: AbortSignal
  release: () => Promise<void>
}

async function connect(): Promise<Connection> {
  const name = db.primaryConnectionName
  db.manager.connect(name)
  // Made from the settings in config/database.ts, but not part of the pool.
  const connecting = db.manager.get(name)!.connection!.client!.client.acquireRawConnection()
  const patience = new AbortController()
  const late = sleep(PATIENCE_MS, 'late' as const, { signal: patience.signal, ref: false })
  late.catch(() => {})
  try {
    const connection = await Promise.race([connecting, late])
    if (connection !== 'late') return connection
    connecting.then(close, () => {})
    throw new Error('The database did not take a connection in time')
  } finally {
    patience.abort()
  }
}

/** Does not wait for ever for a server that does not answer. */
async function close(connection: Connection) {
  const ended = connection.end().catch(() => {})
  await Promise.race([ended, sleep(PATIENCE_MS, null, { ref: false })])
}

/**
 * Null when another process is at this task. Does not wait for it.
 *
 * The limit is for the server as well: it closes the connection a minute later
 * when this process no longer can, because it is frozen or its machine is gone
 * without a word.
 */
export async function takeLock(task: string, limitMs: number): Promise<TaskLock | null> {
  const connection = await connect()
  const lost = new AbortController()
  let released = false
  const gone = () => {
    if (!released) lost.abort()
  }
  connection.on('error', gone)
  connection.on('end', gone)
  const release = async () => {
    released = true
    await close(connection)
  }

  try {
    await connection.query(
      `SELECT set_config('application_name', $1, false),
              set_config('idle_session_timeout', $2, false),
              set_config('tcp_keepalives_idle', '60', false),
              set_config('tcp_keepalives_interval', '10', false),
              set_config('tcp_keepalives_count', '3', false)`,
      [`scheduler ${task}`, String(limitMs + 60_000)]
    )
    const { rows } = await connection.query(
      'SELECT pg_try_advisory_lock($1, hashtext($2)) AS mine',
      [LOCKS, task]
    )
    if (rows[0].mine) return { lost: lost.signal, release }
  } catch (error) {
    await release()
    throw error
  }
  await release()
  return null
}
