import { BaseMail } from '@adonisjs/mail'
import type JobAlert from '#models/job_alert'
import type Job from '#models/job'
import { companyWithClient } from '#domain/house'
import { absoluteUrl } from '#services/links'

export default class JobAlertDigest extends BaseMail {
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
