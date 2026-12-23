import Application from '#models/application'
import CaseAttempt from '#models/case_attempt'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export type CaseUpdate = 'finished' | 'unfinished' | 'declined' | 'declined_reminder'

const SUBJECTS: Record<CaseUpdate, (job: string) => string> = {
  finished: (job) => `A case for ${job} is finished`,
  unfinished: (job) => `A case for ${job} stopped early`,
  declined: (job) => `An applicant for ${job} would rather show their work in another way`,
  declined_reminder: (job) =>
    `Not answered yet: an applicant for ${job} would rather show their work in another way`,
}

/** News about a case for the team. It names nobody: that stays behind the sign-in. */
export default class CaseUpdateNotification extends QueuedMail {
  readonly queueName = 'case_update'
  subject: string

  constructor(
    private to: string[],
    private job: string,
    private applicationId: number,
    readonly event: CaseUpdate
  ) {
    super()
    this.subject = SUBJECTS[event](job)
  }

  toQueue() {
    return { applicationId: this.applicationId, event: this.event }
  }

  static async fromQueue(data: { applicationId: number; event: CaseUpdate }) {
    const { applicationId, event } = data
    const application = await Application.query()
      .where('id', applicationId)
      .whereNull('anonymised_at')
      .preload('job')
      .first()
    const attempt = application && (await CaseAttempt.findBy('applicationId', applicationId))
    if (!application || !attempt) return null
    if (event.startsWith('declined')) {
      // They do it after all, or somebody has answered.
      if (attempt.status !== 'declined' || attempt.wayAnswer) return null
    } else if (attempt.status === 'active') {
      return null
    }
    const team = await mailAddressesOf(application.job.companyId, 'interviews', { applicationId })
    if (!team.length) return null
    return new CaseUpdateNotification(team, application.job.title, applicationId, event)
  }

  prepare() {
    const { job, event, applicationId } = this
    const data = {
      job,
      event,
      url: absoluteUrl(
        `/employer/applications/${applicationId}${event.startsWith('declined') ? '' : '/case'}`
      ),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/case_update', data)
      .textView('emails/case_update_text', data)
  }
}
