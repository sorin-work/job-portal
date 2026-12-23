import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import Timesheet from '#models/timesheet'
import { formatMinutes } from '#domain/hourly_pay'
import { formatWeek } from '#domain/weeks'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * Tells the team which weeks wait for approval: all of them in one email, as
 * they are when it is sent. Names stay behind the sign-in, as in the
 * other emails to companies.
 */
export default class TimesheetsWaitingNotification extends QueuedMail {
  readonly queueName = 'timesheets_waiting'
  subject: string

  constructor(
    private to: string[],
    private company: { id: number; name: string },
    private weeks: Array<{ title: string; monday: string; minutes: number; correction: boolean }>
  ) {
    super()
    this.subject =
      weeks.length === 1
        ? 'Hours of a contractor wait for approval'
        : `Hours of contractors wait for approval: ${weeks.length} weeks`
  }

  toQueue() {
    return { companyId: this.company.id }
  }

  /** Null when everything is decided or taken back, or nobody is there to tell. */
  static async forCompany(companyId: number, trx?: TransactionClientContract) {
    const options = trx ? { client: trx } : undefined
    const company = await Company.find(companyId, options)
    const sheets = await Timesheet.query(options)
      .where('status', 'submitted')
      .whereHas('engagement', (q) => q.where('company_id', companyId))
      .preload('engagement')
      .orderBy('week_starts_on')
      .orderBy('id')
    const team = company && sheets.length ? await mailAddressesOf(companyId, 'work') : []
    if (!company || !team.length) return null
    return new TimesheetsWaitingNotification(
      team,
      { id: company.id, name: company.name },
      sheets.map((sheet) => ({
        title: sheet.engagement.title,
        monday: sheet.weekStartsOn,
        minutes: sheet.minutes,
        correction: sheet.isCorrection,
      }))
    )
  }

  static fromQueue({ companyId }: { companyId: number }) {
    return TimesheetsWaitingNotification.forCompany(companyId)
  }

  prepare() {
    const data = {
      company: this.company.name,
      weeks: this.weeks.map(
        ({ title, monday, minutes, correction }) =>
          `${title}, ${formatWeek(monday)}: ${correction ? 'correction, ' : ''}${formatMinutes(minutes, { sign: correction })} hours`
      ),
      url: absoluteUrl('/employer/work'),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/timesheets_waiting', data)
      .textView('emails/timesheets_waiting_text', data)
  }
}
