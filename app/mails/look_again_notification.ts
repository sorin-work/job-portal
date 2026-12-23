import type Application from '#models/application'
import LookAgainRequest from '#models/look_again_request'
import { lookAgainState } from '#domain/look_again'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** `soon` and `late` are the reminders before and after the answer is due. */
export type LookAgainEvent = 'asked' | 'soon' | 'late'

const SUBJECTS: Record<LookAgainEvent, (job: string) => string> = {
  asked: (job) => `An applicant for ${job} asks a person to look at their interview again`,
  soon: (job) => `Reminder: an applicant for ${job} waits for an answer about their interview`,
  late: (job) => `Overdue: an applicant for ${job} has no answer about their interview yet`,
}

/** To the team. It names nobody, and leaves the reason behind the sign-in. */
export default class LookAgainNotification extends QueuedMail {
  readonly queueName = 'look_again'
  subject: string

  constructor(
    private to: string[],
    private application: Application,
    private request: LookAgainRequest,
    readonly event: LookAgainEvent
  ) {
    super()
    this.subject = SUBJECTS[event](application.job.title)
  }

  toQueue() {
    return { requestId: this.request.id, event: this.event }
  }

  static async fromQueue({ requestId, event }: { requestId: number; event: LookAgainEvent }) {
    const request = await LookAgainRequest.query()
      .where('id', requestId)
      .preload('interview', (q) =>
        q.preload('application', (application) => application.preload('job'))
      )
      .first()
    if (!request) return null
    const { application } = request.interview
    const state = lookAgainState(
      {
        status: application.status,
        dueAt: request.dueAt.toJSDate(),
        answeredAt: request.answeredAt?.toJSDate() ?? null,
      },
      new Date()
    )
    if (state === 'answered' || state === 'ended') return null
    // The one after it says more.
    if (state === 'late' && event === 'soon') return null
    const team = await mailAddressesOf(application.job.companyId, 'interviews', {
      about: { applicationId: application.id },
    })
    return team.length ? new LookAgainNotification(team, application, request, event) : null
  }

  prepare() {
    const data = {
      job: this.application.job.title,
      event: this.event,
      due: `${this.request.dueAt.toUTC().setLocale('en').toFormat('d LLLL yyyy, HH:mm')} UTC`,
      url: absoluteUrl(`/employer/applications/${this.application.id}#look-again`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/look_again', data)
      .textView('emails/look_again_text', data)
  }
}
