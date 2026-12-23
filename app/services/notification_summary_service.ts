import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import NotificationSummary from '#mails/notification_summary'
import Notification from '#models/notification'
import { lastSummaryTime } from '#domain/notification_kinds'
import { lockSettings } from '#services/notification_service'

/**
 * The daily summary: one email in the morning with what arrived since the last
 * one and is still unread. Called by the scheduler on every round.
 */
export async function sendDueSummaries(now: DateTime = DateTime.now()): Promise<number> {
  const { rows } = await db.rawQuery(
    `SELECT item.user_id, min(item.created_at) AS oldest,
            coalesce(settings.time_zone, preferences.time_zone, 'UTC') AS zone
     FROM notifications AS item
     LEFT JOIN notification_settings AS settings ON settings.user_id = item.user_id
     LEFT JOIN candidate_preferences AS preferences ON preferences.user_id = item.user_id
     WHERE item.in_summary
     GROUP BY item.user_id, settings.time_zone, preferences.time_zone
     ORDER BY item.user_id`
  )
  let queued = 0
  for (const { user_id: userId, oldest, zone } of rows) {
    try {
      const morning = lastSummaryTime(now.toJSDate(), zone)
      // Everything has arrived since this morning: it waits for the next one.
      if (oldest >= morning) continue
      if (await sendSummary(userId, morning, now)) queued++
    } catch (error) {
      logger.error({ err: error, userId }, 'daily summary failed')
    }
  }
  return queued
}

/**
 * The items leave the list with the email, or neither happens. Another
 * scheduler waits for the row and then finds that this morning is done.
 */
async function sendSummary(userId: number, morning: Date, now: DateTime) {
  return db.transaction(async (trx) => {
    const settings = await lockSettings(userId, trx)
    if (settings.summaryAt && settings.summaryAt.toJSDate() >= morning) return false
    const waiting = await Notification.query({ client: trx })
      .where({ user_id: userId, in_summary: true })
      .orderBy('id')
      .forUpdate()
    if (!waiting.length) return false
    const ids = waiting.map(({ id }) => id)
    await Notification.query({ client: trx }).whereIn('id', ids).update({ in_summary: false })
    const message = await NotificationSummary.about(userId, ids, trx)
    if (!message) return false
    await settings.merge({ summaryAt: now }).save()
    await mail.sendLater(message, { client: trx })
    return true
  })
}
