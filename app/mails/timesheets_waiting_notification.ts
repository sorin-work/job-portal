import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Company from '#models/company'
import Timesheet from '#models/timesheet'
import { formatMinutes } from '#domain/hourly_pay'
import { formatWeek } from '#domain/weeks'
import { mailAddressesOf, peopleOf, type Seat } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { onlyApplicants } from '#services/team_scope'

/**
 * Tells the team which weeks wait for approval: all of them in one email, as
 * they are when it is sent. Whoever does not see the whole company gets an
 * email of their own, with the weeks they can open. Names stay behind the
 * sign-in, as in the other emails to companies.
 */
export default class TimesheetsWaitingNotification extends QueuedMail {
  readonly queueName = 'timesheets_waiting'
  subject: string

  constructor(
    private to: string[],
    private company: { id: number; name: string },
    private weeks: Array<{ title: string; monday: string; minutes: number; correction: boolean }>,
    /** Whose email this is; null for the one to everybody who sees the whole company. */
    private personId: number | null = null
  ) {
    super()
    this.subject =
      weeks.length === 1
        ? 'Hours of a contractor wait for approval'
        : `Hours of contractors wait for approval: ${weeks.length} weeks`
  }

  get userId() {
    return this.personId
  }

  toQueue() {
    return { companyId: this.company.id, userId: this.userId }
  }

  /** Null when everything is decided or taken back, or nobody is there to tell. */
  static async forCompany(companyId: number, trx?: TransactionClientContract) {
    const sheets = await waiting(companyId, null, trx)
    const team = sheets.length ? await mailAddressesOf(companyId, 'work', 'company', { trx }) : []
    return this.#about(companyId, sheets, team, null, trx)
  }

  /** For one of those who see only a part of it. Null also when they left or see it all now. */
  static async forPerson(companyId: number, userId: number, trx?: TransactionClientContract) {
    const people = await narrowPeople(companyId, trx)
    const person = people.find(({ id }) => id === userId)
    if (!person) return null
    const sheets = await waiting(companyId, person.seat, trx)
    return this.#about(companyId, sheets, [person.email], userId, trx)
  }

  static async forTeam(companyId: number, trx?: TransactionClientContract) {
    const messages = [await this.forCompany(companyId, trx)]
    for (const { id } of await narrowPeople(companyId, trx)) {
      messages.push(await this.forPerson(companyId, id, trx))
    }
    return messages.filter((message) => message !== null)
  }

  static async #about(
    companyId: number,
    sheets: Timesheet[],
    team: string[],
    userId: number | null,
    trx?: TransactionClientContract
  ) {
    const company = await Company.find(companyId, trx ? { client: trx } : undefined)
    if (!company || !sheets.length || !team.length) return null
    return new TimesheetsWaitingNotification(
      team,
      { id: company.id, name: company.name },
      sheets.map((sheet) => ({
        title: sheet.engagement.title,
        monday: sheet.weekStartsOn,
        minutes: sheet.minutes,
        correction: sheet.isCorrection,
      })),
      userId
    )
  }

  static fromQueue({ companyId, userId }: { companyId: number; userId?: number | null }) {
    return userId ? this.forPerson(companyId, userId) : this.forCompany(companyId)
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

/** The weeks that wait, for the whole company or for what this seat reaches. */
function waiting(companyId: number, seat: Seat | null, trx?: TransactionClientContract) {
  return Timesheet.query(trx ? { client: trx } : undefined)
    .where('status', 'submitted')
    .whereHas('engagement', (q) => {
      q.where('company_id', companyId)
      if (seat) q.whereHas('application', (a) => onlyApplicants(a, { membership: seat }))
    })
    .preload('engagement')
    .orderBy('week_starts_on')
    .orderBy('id')
}

async function narrowPeople(companyId: number, trx?: TransactionClientContract) {
  const people = await peopleOf(companyId, trx)
  return people.filter(({ seat }) => seat.reach !== 'company' && seat.may('work.approve'))
}
