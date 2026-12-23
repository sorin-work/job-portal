import db from '@adonisjs/lucid/services/db'
import { agoText, isQuiet } from '#domain/scheduler'

/** Writes down that a round has ended, for the page /admin/background. */
export async function noteRound(everyMinutes: number, failed: string[], now = new Date()) {
  await db.rawQuery(
    `INSERT INTO scheduler_rounds (id, ended_at, every_minutes, failed) VALUES (1, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET ended_at = excluded.ended_at,
       every_minutes = excluded.every_minutes, failed = excluded.failed`,
    [now, Math.ceil(everyMinutes), JSON.stringify(failed)] as any[]
  )
}

/** Whether somebody does the periodic work, for admins. */
export async function schedulerOverview(now = new Date()) {
  const last = await db.from('scheduler_rounds').where('id', 1).first()
  const endedAt: Date | null = last?.ended_at ?? null
  return {
    lastRound: endedAt && agoText(endedAt, now),
    quiet: isQuiet(endedAt, last?.every_minutes ?? 0, now),
    /** Names of tasks that went wrong in the last round. */
    failed: (last?.failed ?? []) as string[],
  }
}
