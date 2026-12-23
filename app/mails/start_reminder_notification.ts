import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import User from '#models/user'
import { formatCalendarDate } from '#domain/availability'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'
import { openWorkOf, type OpenWork } from '#services/start_reminders'

/** What somebody still has to do before the start, over all their projects. */
export default class StartReminderNotification extends QueuedMail {
  readonly queueName = 'start_reminder'
  subject: string

  constructor(
    private to: { id: number; email: string; name: string },
    private work: OpenWork[]
  ) {
    super()
    this.subject =
      work.length === 1
        ? `Still to do before you start: ${work[0].project}`
        : `Still to do before you start in ${work.length} projects`
  }

  get userId() {
    return this.to.id
  }

  toQueue() {
    return { userId: this.to.id }
  }

  /** Null when nothing is left that they can do now. */
  static async about(userId: number, trx?: TransactionClientContract) {
    const user = await User.query({ client: trx }).where('id', userId).first()
    if (!user) return null
    const work = await openWorkOf(userId, trx)
    if (!work.length) return null
    return new StartReminderNotification(
      { id: user.id, email: user.email, name: user.fullName },
      work
    )
  }

  static fromQueue({ userId }: { userId: number }) {
    return StartReminderNotification.about(userId)
  }

  prepare() {
    const data = {
      name: this.to.name,
      projects: this.work.map(({ placeId, project, company, open, startsOn }) => ({
        project,
        company,
        open: open === 1 ? 'one thing' : `${open} things`,
        startsOn: formatCalendarDate(startsOn),
        url: absoluteUrl(`/project-places/${placeId}`),
      })),
      // The list of their places has all of them.
      url: absoluteUrl(
        this.work.length === 1 ? `/project-places/${this.work[0].placeId}` : '/applications'
      ),
    }
    this.message
      .to(this.to.email)
      .htmlView('emails/start_reminder', data)
      .textView('emails/start_reminder_text', data)
  }
}
