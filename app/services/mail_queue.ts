import { BaseMail, FakeMailer, type Mailer } from '@adonisjs/mail'
import mail from '@adonisjs/mail/services/main'
import encryption from '@adonisjs/core/services/encryption'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { MailTransportContract } from '@adonisjs/mail/types'
import { defineJob } from '#services/background/queue'
import { appUrl } from '#services/links'

/**
 * Emails through the background queue. `mail.sendLater(new SomeMail(...))`
 * stores which email it is and a few ids. The worker makes the email again
 * from what the database says by then, and leaves it out when it has become
 * pointless: the account is gone, the link is used up.
 *
 *   await mail.sendLater(new SomeMail(...), { client: trx })
 *
 * makes it part of a transaction. In tests `mail.fake()` still wins.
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
  | 'offer'
  | 'offer_answer'
  | 'password_reset'
  | 'project_news'
  | 'project_offer'
  | 'project_team'
  | 'referral_confirm'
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
  offer: () => import('#mails/offer_notification'),
  offer_answer: () => import('#mails/offer_answer_notification'),
  password_reset: () => import('#mails/password_reset_notification'),
  project_news: () => import('#mails/project_news_notification'),
  project_offer: () => import('#mails/project_offer_notification'),
  project_team: () => import('#mails/project_team_notification'),
  referral_confirm: () => import('#mails/referral_confirm_notification'),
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

  /** Ids, not copies. A secret goes through `seal()`. */
  abstract toQueue(): object

  /** The account it is sent to or about, if there is one: the job goes with it. */
  get userId(): number | null {
    return null
  }

  async sendLater<T extends MailTransportContract>(mailer: Mailer<T>, config?: any) {
    if (mailer instanceof FakeMailer) return super.sendLater(mailer)
    const { client, ...unknown } = (config ?? {}) as { client?: TransactionClientContract }
    if (Object.keys(unknown).length) throw new Error('sendLater() only takes { client }')
    await mailJob.add(
      { mail: this.queueName, data: this.toQueue() },
      { client, userId: this.userId }
    )
  }
}

export const mailJob = defineJob<{ mail: MailName; data: object }>('mail', {
  retryAfter: [1, 5, 30],
  async run(payload, job) {
    const { default: Mail } = await MAILS[payload.mail]()
    const message = await Mail.fromQueue(payload.data)
    if (!message) return 'dropped'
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
