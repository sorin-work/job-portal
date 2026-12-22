import JobAlert from '#models/job_alert'
import Job from '#models/job'
import { companyWithClient } from '#domain/house'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export default class JobAlertDigest extends QueuedMail {
  readonly queueName = 'job_alert'
  subject: string

  constructor(
    private alert: JobAlert,
    private email: string,
    private jobs: Job[],
    private more: boolean
  ) {
    super()
    const name = alert.name.length > 60 ? `${alert.name.slice(0, 59)}…` : alert.name
    this.subject =
      jobs.length === 1
        ? `1 new job for ${name}`
        : `${jobs.length}${more ? '+' : ''} new jobs for ${name}`
  }

  get userId() {
    return this.alert.userId
  }

  toQueue() {
    return { alertId: this.alert.id, jobIds: this.jobs.map(({ id }) => id), more: this.more }
  }

  static async fromQueue(data: { alertId: number; jobIds: number[]; more: boolean }) {
    const alert = await JobAlert.query().where('id', data.alertId).preload('user').first()
    if (!alert) return null
    const found = await Job.query()
      .withScopes((scopes) => scopes.listed())
      .whereIn('jobs.id', data.jobIds)
      .preload('company')
    // As they were sorted, without those that have closed since.
    const jobs = data.jobIds.flatMap((id) => found.filter((job) => job.id === id))
    if (!jobs.length) return null
    return new JobAlertDigest(alert, alert.user.email, jobs, data.more)
  }

  prepare() {
    const unsubscribe = absoluteUrl(`/alerts/unsubscribe/${this.alert.unsubscribeToken}`)
    const data = {
      alert: { name: this.alert.name },
      jobs: this.jobs.map((job) => ({
        title: job.title,
        company: companyWithClient(job.company.name, job.client),
        facts: [job.location, job.salaryText].filter(Boolean).join(' · '),
        url: absoluteUrl(job.path),
      })),
      more: this.more,
      searchUrl: absoluteUrl(`/jobs${this.alert.query ? `?${this.alert.query}` : ''}`),
      unsubscribe,
    }
    this.message
      .to(this.email)
      .header('List-Unsubscribe', `<${unsubscribe}>`)
      .htmlView('emails/job_alert', data)
      .textView('emails/job_alert_text', data)
  }
}
