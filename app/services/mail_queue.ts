import { BaseMail, FakeMailer, type Mailer } from '@adonisjs/mail'
import mail from '@adonisjs/mail/services/main'
import encryption from '@adonisjs/core/services/encryption'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { MailTransportContract } from '@adonisjs/mail/types'
import { defineJob } from '#services/background/queue'
import { absoluteUrl, appUrl, stopMailUrl } from '#services/links'
import { sortOut } from '#services/notification_service'
import { kindOf } from '#domain/mail_kinds'
import { NOTIFICATION_KINDS } from '#domain/notification_kinds'
import User from '#models/user'

/**
 * Emails through the background queue. `mail.sendLater(new SomeMail(...))`
 * stores which email it is and a few ids. The worker makes the email again
 * from what the database says by then, and leaves it out when it has become
 * pointless: the account is gone, the link is used up.
 *
 *   await mail.sendLater(new SomeMail(...), { client: trx })
 *
 * makes it part of a transaction. In tests `mail.fake()` still wins.
 *
 * Not everybody wants everything by email. Who has chosen what is looked up in
 * one place, when the email is about to go out: `sortOut` in
 * notification_service.ts. The emails themselves know nothing of it.
 */

type QueueableMail = {
  default: { fromQueue: (data: any) => Promise<QueuedMail | null> }
}

/** The names emails are stored with. One that is in use stays. */
export type MailName =
  | 'advert_ending'
  | 'application_received'
  | 'application_status'
  | 'application_withdrawn'
  | 'billing'
  | 'company_invitation'
  | 'contact_accepted'
  | 'contact_request'
  | 'engagement_update'
  | 'exercise_invitation'
  | 'exercise_update'
  | 'interview_invitation'
  | 'interview_judgement'
  | 'interview_update'
  | 'invoice_update'
  | 'job_alert'
  | 'llm_budget'
  | 'look_again'
  | 'moderation'
  | 'money_problem'
  | 'new_application'
  | 'notification_summary'
  | 'offer'
  | 'offer_answer'
  | 'password_reset'
  | 'person_answer'
  | 'project_news'
  | 'project_offer'
  | 'project_team'
  | 'referral_confirm'
  | 'start_documents'
  | 'start_news'
  | 'start_reminder'
  | 'talk_booked'
  | 'talk_cancelled'
  | 'talk_invitation'
  | 'talk_reminder'
  | 'talk_times_wanted'
  | 'timesheet_decision'
  | 'timesheet_reminder'
  | 'timesheets_waiting'
  | 'verify_email'
  | 'video_answers_sent'
  | 'video_invitation'
  | 'webhook_off'

const MAILS: Record<MailName, () => Promise<QueueableMail>> = {
  advert_ending: () => import('#mails/advert_ending_notification'),
  application_received: () => import('#mails/application_received_notification'),
  application_status: () => import('#mails/application_status_notification'),
  application_withdrawn: () => import('#mails/application_withdrawn_notification'),
  billing: () => import('#mails/billing_notification'),
  company_invitation: () => import('#mails/company_invitation_notification'),
  contact_accepted: () => import('#mails/contact_accepted_notification'),
  contact_request: () => import('#mails/contact_request_notification'),
  engagement_update: () => import('#mails/engagement_update_notification'),
  exercise_invitation: () => import('#mails/exercise_invitation_notification'),
  exercise_update: () => import('#mails/exercise_update_notification'),
  interview_invitation: () => import('#mails/interview_invitation_notification'),
  interview_judgement: () => import('#mails/interview_judgement_notification'),
  interview_update: () => import('#mails/interview_update_notification'),
  invoice_update: () => import('#mails/invoice_update_notification'),
  job_alert: () => import('#mails/job_alert_digest'),
  llm_budget: () => import('#mails/llm_budget_notification'),
  look_again: () => import('#mails/look_again_notification'),
  moderation: () => import('#mails/moderation_notification'),
  money_problem: () => import('#mails/money_problem_notification'),
  new_application: () => import('#mails/new_application_notification'),
  notification_summary: () => import('#mails/notification_summary'),
  offer: () => import('#mails/offer_notification'),
  offer_answer: () => import('#mails/offer_answer_notification'),
  password_reset: () => import('#mails/password_reset_notification'),
  person_answer: () => import('#mails/person_answer_notification'),
  project_news: () => import('#mails/project_news_notification'),
  project_offer: () => import('#mails/project_offer_notification'),
  project_team: () => import('#mails/project_team_notification'),
  referral_confirm: () => import('#mails/referral_confirm_notification'),
  start_documents: () => import('#mails/start_documents_notification'),
  start_news: () => import('#mails/start_news_notification'),
  start_reminder: () => import('#mails/start_reminder_notification'),
  talk_booked: () => import('#mails/talk_booked_notification'),
  talk_cancelled: () => import('#mails/talk_cancelled_notification'),
  talk_invitation: () => import('#mails/talk_invitation_notification'),
  talk_reminder: () => import('#mails/talk_reminder_notification'),
  talk_times_wanted: () => import('#mails/talk_times_wanted_notification'),
  timesheet_decision: () => import('#mails/timesheet_decision_notification'),
  timesheet_reminder: () => import('#mails/timesheet_reminder_notification'),
  timesheets_waiting: () => import('#mails/timesheets_waiting_notification'),
  verify_email: () => import('#mails/verify_email_notification'),
  video_answers_sent: () => import('#mails/video_answers_sent_notification'),
  video_invitation: () => import('#mails/video_invitation_notification'),
  webhook_off: () => import('#mails/webhook_off_notification'),
}

/**
 * An email the queue can keep. Next to `prepare()` it needs `toQueue()`, what
 * to store, and a static `fromQueue()`, which makes the same email from that
 * or returns null when nobody should get it any more.
 */
export abstract class QueuedMail extends BaseMail {
  abstract readonly queueName: MailName

  /**
   * True when somebody has dealt with it since. It is still true and still at
   * the bell, but no summary has to tell anybody.
   */
  settled = false

  #written = false
  #inTransaction = false
  #leadsTo: string | null = null

  /** Ids, not copies. A secret goes through `seal()`. */
  abstract toQueue(): object

  /** The account it is sent to or about, if there is one: the job goes with it. */
  get userId(): number | null {
    return null
  }

  /**
   * Where the bell leads: the page the template links to as `url`. Known once
   * it is composed. Only ids may be in it, because it is stored.
   */
  get path(): string | null {
    if (this.#written) return this.#leadsTo
    const data = this.message.contentViews.html?.data
    const url: unknown = data?.url ?? data?.action?.url
    const site = appUrl()
    return typeof url === 'string' && url.startsWith(`${site}/`) ? url.slice(site.length) : null
  }

  /** Everybody it goes to. Known once it is composed. */
  get addressees(): string[] {
    const { to, bcc } = this.message.nodeMailerMessage
    return [to ?? [], bcc ?? []]
      .flat()
      .map((entry) => (typeof entry === 'string' ? entry : entry.address))
  }

  /** Only the first is in the address line, as in every email to a team. */
  set addressees(emails: string[]) {
    const { nodeMailerMessage } = this.message
    nodeMailerMessage.to = emails.slice(0, 1)
    if (emails.length > 1) nodeMailerMessage.bcc = emails.slice(1)
    else delete nodeMailerMessage.bcc
  }

  /** Subject, receivers and data, without writing the text. */
  async compose() {
    await super.build()
  }

  async build() {
    if (this.#written) return
    await this.compose()
    this.#leadsTo = this.path
    this.#written = true
    await this.message.computeContents()
    this.message.contentViews = {}
    await this.#addChoice()
  }

  async buildWithContents() {
    await this.build()
  }

  /**
   * How to get fewer of these, where there is a choice. A link that turns the
   * kind off without signing in is personal, so it is only in an email to one.
   */
  async #addChoice() {
    const kind = kindOf(this.queueName)
    if (!kind) return
    const [email, ...others] = this.addressees
    const isPersonal = email && !others.length && !this.#inTransaction
    const user = isPersonal ? await User.findBy('email', email) : null
    const lines = [
      { text: 'Choose what you get by email', url: absoluteUrl('/notifications/settings') },
    ]
    if (user) {
      const url = stopMailUrl(user.id, kind)
      this.message.header('List-Unsubscribe', `<${url}>`)
      lines.unshift({ text: `Stop emails about: ${NOTIFICATION_KINDS[kind].label}`, url })
    }
    addFooter(this.message.nodeMailerMessage, lines)
  }

  async sendLater<T extends MailTransportContract>(mailer: Mailer<T>, config?: any) {
    if (mailer instanceof FakeMailer) {
      // Written here and now, perhaps while a transaction waits for it. Looking
      // somebody up would take a second connection, and those can run out.
      this.#inTransaction = true
      return super.sendLater(mailer)
    }
    const { client, ...unknown } = (config ?? {}) as { client?: TransactionClientContract }
    if (Object.keys(unknown).length) throw new Error('sendLater() only takes { client }')
    await mailJob.add(
      { mail: this.queueName, data: this.toQueue() },
      { client, userId: this.userId }
    )
  }
}

/** Below the box of the layout, or at the end of an email without one. */
function addFooter(
  message: { html?: unknown; text?: unknown },
  lines: Array<{ text: string; url: string }>
) {
  const links = lines
    .map(({ text, url }) => `<a href="${url}" style="color:#64748b;">${text}</a>`)
    .join(' · ')
  const line = `<p style="max-width:560px;margin:8px auto 0;font-size:12px;color:#64748b;">${links}</p>`
  if (typeof message.html === 'string') {
    message.html = message.html.includes('</body>')
      ? message.html.replace('</body>', () => `${line}\n  </body>`)
      : message.html + line
  }
  if (typeof message.text === 'string') {
    const text = lines.map((entry) => `${entry.text}: ${entry.url}`).join('\n')
    message.text = `${message.text.trimEnd()}\n\n${text}\n`
  }
}

/**
 * The email as it would be written now, or null when there is nothing to say
 * any more. The bell and the daily summary make their lines from it, too. Throws
 * for a name that only a newer version knows, so that nothing of it is lost.
 */
export async function remake(name: MailName, data: object): Promise<QueuedMail | null> {
  const { default: Mail } = await MAILS[name]()
  const message = await Mail.fromQueue(data)
  await message?.compose()
  return message
}

export const mailJob = defineJob<{ mail: MailName; data: object }>('mail', {
  retryAfter: [1, 5, 30],
  async run(payload, job) {
    const message = await remake(payload.mail, payload.data)
    if (!message) return 'dropped'
    if (!(await sortOut(message, payload.data, job.reference))) return 'kept'
    // The same at every try. If a worker dies after sending and before saying
    // so, the second copy is recognisable as one.
    message.message.messageId(`<job-${job.reference}@${new URL(appUrl()).hostname}>`)
    await mail.send(message)
    return 'sent'
  },
})

const SEAL = 'queued_mail'

/** Links in emails open accounts, and a copy of the database must not hand them out. */
export function seal(secret: string) {
  return encryption.encrypt(secret, undefined, SEAL)
}

/** Null when the app key has changed since. */
export function unseal(sealed: string) {
  return encryption.decrypt<string>(sealed, SEAL)
}
