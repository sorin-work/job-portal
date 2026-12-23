import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Timesheet from '#models/timesheet'
import { formatMinutes, formatMoney } from '#domain/hourly_pay'
import { formatWeek } from '#domain/weeks'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

type Decided = {
  id: number
  version: number
  approved: boolean
  isCorrection: boolean
  /** The company asks for a correction; the contractor has not written one yet. */
  asked: boolean
  reason: string | null
  monday: string
  minutes: number
  amount: string | null
  engagementId: number
  company: string
}

/** What the company decided about a week, with its reason when it comes back. */
export default class TimesheetDecisionNotification extends QueuedMail {
  readonly queueName = 'timesheet_decision'
  subject: string

  constructor(
    private to: { id: number; email: string; name: string },
    private sheet: Decided
  ) {
    super()
    const week = formatWeek(sheet.monday)
    this.subject = sheet.approved
      ? `Approved: your hours for ${week}`
      : sheet.asked
        ? `Please correct your hours for ${week}`
        : `Sent back: your hours for ${week}`
  }

  get userId() {
    return this.to.id
  }

  toQueue() {
    return { timesheetId: this.sheet.id, version: this.sheet.version }
  }

  /** Null when nothing is decided, or there is nobody to tell. */
  static async about(id: number, trx?: TransactionClientContract) {
    const sheet = await Timesheet.query(trx ? { client: trx } : undefined)
      .where('id', id)
      .whereIn('status', ['approved', 'returned'])
      .preload('engagement', (q) => q.preload('contractor').preload('company'))
      .first()
    const contractor = sheet?.engagement.contractor
    if (!sheet || !contractor) return null
    return new TimesheetDecisionNotification(
      { id: contractor.id, email: contractor.email, name: contractor.fullName },
      {
        id: sheet.id,
        version: sheet.version,
        approved: sheet.status === 'approved',
        isCorrection: sheet.isCorrection,
        asked: sheet.status === 'returned' && sheet.isCorrection && !sheet.correctionReason,
        reason: sheet.returnReason,
        monday: sheet.weekStartsOn,
        minutes: sheet.minutes,
        amount: sheet.amount === null ? null : formatMoney(sheet.amount, sheet.engagement.currency),
        engagementId: sheet.engagementId,
        company: sheet.engagement.company.name,
      }
    )
  }

  /** Another version means that the contractor is at it again already. */
  static async fromQueue({ timesheetId, version }: { timesheetId: number; version: number }) {
    const message = await TimesheetDecisionNotification.about(timesheetId)
    return message?.sheet.version === version ? message : null
  }

  prepare() {
    const { sheet } = this
    const data = {
      name: this.to.name,
      company: sheet.company,
      approved: sheet.approved,
      asked: sheet.asked,
      what: sheet.isCorrection ? 'correction' : 'hours',
      reason: sheet.reason,
      week: formatWeek(sheet.monday),
      hours: formatMinutes(sheet.minutes, { sign: sheet.isCorrection }),
      amount: sheet.amount,
      url: absoluteUrl(`/work/${sheet.engagementId}/weeks/${sheet.monday}`),
    }
    this.message
      .to(this.to.email)
      .htmlView('emails/timesheet_decision', data)
      .textView('emails/timesheet_decision_text', data)
  }
}
