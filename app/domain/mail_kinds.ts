import type { MailName } from '#services/mail_queue'
import type { NotificationKind } from './notification_kinds.js'

/**
 * Every email and what people can choose about it. A new email does not
 * compile until somebody has decided:
 *
 * - a kind: people choose between an email at once, the daily summary and only
 *   the bell. Whoever chooses nothing gets the email, and all see it at the bell.
 * - `always_and_bell`: the email goes out whatever somebody chose, and it is at
 *   the bell as well. For money and for what stops working.
 * - `always`: only the email. For links that open an account (they must not be
 *   stored here), for receipts, and for what has a switch of its own.
 *
 * What is at the bell needs a `url` in the data of its template, or a `path`.
 */
export const MAIL_KINDS: Record<MailName, NotificationKind | 'always_and_bell' | 'always'> = {
  advert_ending: 'adverts',
  application_received: 'always',
  application_status: 'moves',
  application_withdrawn: 'applications',
  billing: 'always_and_bell',
  case_invitation: 'invitations',
  case_update: 'interviews',
  // As person_answer.
  case_way: 'moves',
  company_invitation: 'always',
  contact_accepted: 'contacts',
  contact_request: 'requests',
  engagement_update: 'own_work',
  exercise_invitation: 'invitations',
  exercise_update: 'interviews',
  interview_invitation: 'invitations',
  interview_judgement: 'moves',
  interview_update: 'interviews',
  invoice_update: 'always_and_bell',
  // Each alert has its own switch.
  job_alert: 'always',
  llm_budget: 'always_and_bell',
  look_again: 'interviews',
  // Has the words of a moderator in it, and those are not kept here.
  moderation: 'always',
  money_problem: 'always_and_bell',
  new_application: 'applications',
  // Is the choice itself.
  notification_summary: 'always',
  offer: 'moves',
  offer_answer: 'applications',
  password_reset: 'always',
  // An answer somebody waits for; what they may do next hangs on it.
  person_answer: 'moves',
  project_news: 'places',
  project_offer: 'places',
  project_team: 'applications',
  referral_confirm: 'applications',
  talk_booked: 'talks',
  talk_cancelled: 'talks',
  talk_invitation: 'invitations',
  talk_reminder: 'talks',
  talk_times_wanted: 'talks',
  timesheet_decision: 'own_work',
  timesheet_reminder: 'own_work',
  timesheets_waiting: 'work',
  verify_email: 'always',
  video_answers_sent: 'interviews',
  video_invitation: 'invitations',
  webhook_off: 'always_and_bell',
}

/** The kind somebody can choose for, or null when there is no choice. */
export function kindOf(mail: MailName): NotificationKind | null {
  const kind = MAIL_KINDS[mail]
  return kind === 'always' || kind === 'always_and_bell' ? null : kind
}

export const isAtBell = (mail: MailName) => MAIL_KINDS[mail] !== 'always'

/** The emails of a kind, as stored with an item. */
export function mailsOf(kinds: NotificationKind[]): MailName[] {
  const names = Object.keys(MAIL_KINDS) as MailName[]
  return names.filter((name) => {
    const kind = kindOf(name)
    return kind !== null && kinds.includes(kind)
  })
}
