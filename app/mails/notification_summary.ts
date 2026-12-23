import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Notification from '#models/notification'
import User from '#models/user'
import { unreadText } from '#domain/notification_kinds'
import { absoluteUrl, stopMailUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { linesOf } from '#services/notification_service'

/** How many lines fit into one email. The rest is on the site. */
const MOST = 30

type Entry = { text: string; url: string; times: number }

/**
 * The daily summary for one person: what they have not read by the time it is
 * sent, in the words the bell uses. Null when nothing of that is left.
 */
export default class NotificationSummary extends QueuedMail {
  readonly queueName = 'notification_summary'
  subject: string

  private constructor(
    private user: User,
    private itemIds: number[],
    private entries: Entry[],
    news: number
  ) {
    super()
    this.subject = `Your daily summary: ${unreadText(news)}`
  }

  get userId() {
    return this.user.id
  }

  toQueue() {
    return { userId: this.user.id, itemIds: this.itemIds }
  }

  static async about(userId: number, itemIds: number[], trx?: TransactionClientContract) {
    const options = trx ? { client: trx } : undefined
    const user = await User.find(userId, options)
    if (!user) return null
    const items = await Notification.query(options)
      .where('user_id', userId)
      .whereIn('id', itemIds)
      .whereNull('read_at')
      .orderBy('id', 'desc')
    const all = await linesOf(items, user.email, trx)
    const lines = all.filter((line) => !line.settled)
    if (!lines.length) return null

    // Ten applications for one advert are one line with a number.
    const entries = new Map<string, Entry>()
    for (const { id, text } of lines) {
      const before = entries.get(text)
      entries.set(text, {
        text,
        url: absoluteUrl(before ? '/notifications' : `/notifications/${id}`),
        times: (before?.times ?? 0) + 1,
      })
    }
    return new NotificationSummary(user, itemIds, [...entries.values()], lines.length)
  }

  static fromQueue({ userId, itemIds }: { userId: number; itemIds: number[] }) {
    return NotificationSummary.about(userId, itemIds)
  }

  prepare() {
    const stopUrl = stopMailUrl(this.user.id, 'summary')
    const data = {
      name: this.user.fullName,
      entries: this.entries.slice(0, MOST).map(({ text, url, times }) => ({
        url,
        text: times > 1 ? `${text} (${times} times)` : text,
      })),
      more: this.entries.length > MOST,
      allUrl: absoluteUrl('/notifications'),
      settingsUrl: absoluteUrl('/notifications/settings'),
      stopUrl,
    }
    this.message
      .to(this.user.email)
      .header('List-Unsubscribe', `<${stopUrl}>`)
      .htmlView('emails/notification_summary', data)
      .textView('emails/notification_summary_text', data)
  }
}
