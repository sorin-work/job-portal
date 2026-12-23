import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Engagement from '#models/engagement'
import Timesheet from '#models/timesheet'
import { formatMinutes } from '#domain/hourly_pay'
import { formatWeek } from '#domain/weeks'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** Last week is not submitted. Sent once per week, see remindOfWeeks. */
export default class TimesheetReminderNotification extends QueuedMail {
  readonly queueName = 'timesheet_reminder'
  subject: string

  constructor(
    private to: { id: number; email: string; name: string },
    private week: { engagementId: number; monday: string; company: string; minutes: number }
  ) {
    super()
    this.subject = `Your hours for ${formatWeek(week.monday)}`
  }

  get userId() {
    return this.to.id
  }

  toQueue() {
    return { engagementId: this.week.engagementId, monday: this.week.monday }
  }

  /**
   * Null when the week is handed in, approved, or was sent back: about that
   * there was an email already.
   */
  static async forWeek(engagementId: number, monday: string, trx?: TransactionClientContract) {
    const options = trx ? { client: trx } : undefined
    const engagement = await Engagement.query(options)
      .where('id', engagementId)
      .preload('contractor')
      .preload('company')
      .first()
    if (!engagement?.contractor) return null
    const sheet = await Timesheet.query(options)
      .where({ engagement_id: engagementId, week_starts_on: monday, correction: 0 })
      .first()
    if (sheet && sheet.status !== 'draft') return null
    const { id, email, fullName } = engagement.contractor
    return new TimesheetReminderNotification(
      { id, email, name: fullName },
      { engagementId, monday, company: engagement.company.name, minutes: sheet?.minutes ?? 0 }
    )
  }

  static fromQueue({ engagementId, monday }: { engagementId: number; monday: string }) {
    return TimesheetReminderNotification.forWeek(engagementId, monday)
  }

  prepare() {
    const { engagementId, monday, company, minutes } = this.week
    const data = {
      name: this.to.name,
      company,
      week: formatWeek(monday),
      hours: minutes ? formatMinutes(minutes) : null,
      url: absoluteUrl(`/work/${engagementId}/weeks/${monday}`),
    }
    this.message
      .to(this.to.email)
      .htmlView('emails/timesheet_reminder', data)
      .textView('emails/timesheet_reminder_text', data)
  }
}
