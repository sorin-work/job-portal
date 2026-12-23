import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rm, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import DataExport from '#models/data_export'
import type User from '#models/user'
import DataExportNotification from '#mails/data_export_notification'
import {
  EXPORT_FILES_MAX,
  EXPORT_KEEP_DAYS,
  EXPORT_KEEP_FREE,
  nextExportAt,
  type ExportState,
} from '#domain/data_export'
import { defineJob, underway } from '#services/background/queue'
import { storageRoot } from '#services/cv_storage'
import { writeArchive } from '#services/data_export/archive'

/**
 * Asking for the archive, making it in the background, handing it out and
 * deleting it again.
 */

/** The message is for the person who asked. */
export class ExportRefused extends Error {}

const FOLDER = 'exports'
const RETRY_AFTER = [1, 10]
const jobKey = (id: number) => `data_export:${id}`

/* ------------------------------------------------------------------ asking */

/** What there is, with a word for one that nobody makes any more. */
export async function exportOf(userId: number, trx?: TransactionClientContract) {
  const row = await DataExport.findBy('userId', userId, trx && { client: trx })
  return row && { row, state: await stateOf(row) }
}

async function stateOf(row: DataExport): Promise<ExportState> {
  if (row.status === 'waiting') return (await underway(jobKey(row.id))) ? 'waiting' : 'failed'
  if (row.status === 'ready' && row.expiresAt! <= DateTime.now()) return 'none'
  return row.status
}

/** Has an archive made. It takes the place of the one before. */
export async function askForExport(user: User): Promise<DataExport> {
  let old: string | null = null
  const made = await db.transaction(async (trx) => {
    // One after the other, so that two clicks make one.
    await trx.from('users').where('id', user.id).forUpdate().select('id')
    const last = await exportOf(user.id, trx)
    if (last) {
      const next = nextExportAt({ state: last.state, askedAt: last.row.askedAt.toJSDate() })
      if (last.state === 'waiting') {
        throw new ExportRefused('Your data is being put together already.')
      }
      if (next && next > new Date()) {
        const minutes = Math.ceil((next.getTime() - Date.now()) / 60_000)
        throw new ExportRefused(
          `You can ask for your data once an hour. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
        )
      }
      old = last.row.fileKey
      await last.row.delete()
    }
    const row = await DataExport.create(
      { userId: user.id, status: 'waiting', askedAt: DateTime.now() },
      { client: trx }
    )
    await dataExportJob.add({ id: row.id }, { client: trx, userId: user.id, key: jobKey(row.id) })
    return row
  })
  if (old) await deleteArchive(old)
  return made
}

/** The archive this person can download now, or null. */
export async function readyExport(userId: number) {
  const found = await exportOf(userId)
  return found?.state === 'ready' ? found.row : null
}

/* ------------------------------------------------------------------ making */

/**
 * One at a time in the whole app: it reads and writes a lot, and how much disk
 * is free is only true as long as nobody else fills it.
 */
export const dataExportJob = defineJob<{ id: number }>('data_export', {
  retryAfter: RETRY_AFTER,
  lane: { name: 'data_export', limit: 1 },
  async run({ id }, { attempt }) {
    const row = await DataExport.find(id)
    if (row?.status !== 'waiting') return 'gone'
    const key = `${FOLDER}/${randomUUID()}.zip`
    const path = join(storageRoot(), key)
    try {
      await mkdir(join(storageRoot(), FOLDER), { recursive: true })
      const { bavail, bsize } = await statfs(join(storageRoot(), FOLDER))
      const room = Math.max(0, bavail * bsize - EXPORT_KEEP_FREE)
      const files = Math.min(EXPORT_FILES_MAX, room)
      const isMade = await writeArchive(row.userId, path, { files })
      if (isMade) {
        const { size } = await stat(path)
        if (await finish(id, key, size)) return 'made'
      }
      // The account is gone, or another one was asked for.
      await deleteArchive(key)
      return 'gone'
    } catch (error) {
      // A disk that cannot write may not be able to delete either.
      await deleteArchive(key).catch(() => {})
      if (attempt > RETRY_AFTER.length) await giveUp(id)
      throw error
    }
  },
})

async function finish(id: number, key: string, size: number) {
  return db.transaction(async (trx) => {
    const now = DateTime.now()
    const changed = await trx
      .from('data_exports')
      .where({ id, status: 'waiting' })
      .update(
        {
          status: 'ready',
          file_key: key,
          size,
          ready_at: now.toJSDate(),
          expires_at: now.plus({ days: EXPORT_KEEP_DAYS }).toJSDate(),
        },
        ['id']
      )
    if (changed.length) await tell(id, trx)
    return changed.length > 0
  })
}

async function giveUp(id: number) {
  await db.transaction(async (trx) => {
    const changed = await trx
      .from('data_exports')
      .where({ id, status: 'waiting' })
      .update({ status: 'failed' }, ['id'])
    if (changed.length) await tell(id, trx)
  })
}

async function tell(id: number, trx: TransactionClientContract) {
  const message = await DataExportNotification.about(id, trx)
  if (message) await mail.sendLater(message, { client: trx })
}

/* ---------------------------------------------------------------- deleting */

async function deleteArchive(key: string) {
  await rm(join(storageRoot(), key), { force: true })
}

/**
 * Part of deleting an account: the key of its archive, for after the commit.
 * The log of the downloads goes too, because it has the address in it.
 */
export async function forgetExportsOf(userId: number, trx: TransactionClientContract) {
  await trx.from('audit_logs').where('actor_id', userId).whereLike('action', 'account.%').delete()
  const rows = await trx
    .from('data_exports')
    .where('user_id', userId)
    .delete()
    .returning('file_key')
  return rows.flatMap((row) => (row.file_key ? [row.file_key as string] : []))
}

export async function deleteArchives(keys: string[]) {
  for (const key of keys) await deleteArchive(key)
}

/** Longer than any archive takes to write, and its row comes after it. */
const YOUNG_HOURS = 24

/**
 * For the scheduler: archives whose time is over, and files without a row,
 * from a worker that died while it wrote. Returns how many are gone.
 */
export async function sweepExports(now = DateTime.now()): Promise<number> {
  const over = await db
    .from('data_exports')
    .where('expires_at', '<=', now.toJSDate())
    .delete()
    .returning('file_key')
  // Asked for, and neither made nor given up. Nobody waits for it any more.
  await db
    .from('data_exports')
    .whereNull('file_key')
    .where('asked_at', '<', now.minus({ days: EXPORT_KEEP_DAYS }).toJSDate())
    .delete()
  const gone = over.map((row) => row.file_key as string)

  const names = await readdir(join(storageRoot(), FOLDER)).catch(() => [] as string[])
  const old: string[] = []
  for (const name of names) {
    const info = await stat(join(storageRoot(), FOLDER, name)).catch(() => null)
    if (info && info.mtimeMs < now.minus({ hours: YOUNG_HOURS }).toMillis()) {
      old.push(`${FOLDER}/${name}`)
    }
  }
  if (old.length) {
    const known = await db.from('data_exports').whereIn('file_key', old).select('file_key')
    const keys = new Set(known.map((row) => row.file_key as string))
    gone.push(...old.filter((key) => !keys.has(key) && !gone.includes(key)))
  }
  await deleteArchives(gone)
  return gone.length
}
