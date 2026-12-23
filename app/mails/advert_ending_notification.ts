import { DateTime } from 'luxon'
import Application from '#models/application'
import Job from '#models/job'
import { QueuedMail } from '#services/mail_queue'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'

export default class AdvertEndingNotification extends QueuedMail {
  readonly queueName = 'advert_ending'
  subject: string

  constructor(
    private to: string[],
    private job: { id: number; title: string; endsOn: string; applicants: number }
  ) {
    super()
    this.subject = `"${job.title}" ends on ${job.endsOn}`
  }

  toQueue() {
    return { jobId: this.job.id }
  }

  static async fromQueue({ jobId }: { jobId: number }) {
    const job = await Job.find(jobId)
    // Closed, hidden or over: then there is nothing to remind of.
    if (job?.status !== 'published' || job.hiddenAt) return null
    if (!job.expiresAt || job.expiresAt < DateTime.now()) return null
    const team = await mailAddressesOf(job.companyId, 'adverts', { about: { jobId } })
    if (!team.length) return null
    const applicants = await Application.query().where('job_id', job.id).count('* as total')
    return new AdvertEndingNotification(team, {
      id: job.id,
      title: job.title,
      endsOn: job.expiresAt.toFormat('d LLLL yyyy'),
      applicants: Number(applicants[0].$extras.total),
    })
  }

  prepare() {
    const data = { ...this.job, url: absoluteUrl(`/employer/jobs/${this.job.id}/edit`) }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/advert_ending', data)
      .textView('emails/advert_ending_text', data)
  }
}
