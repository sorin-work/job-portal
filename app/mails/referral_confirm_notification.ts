import Referral from '#models/referral'
import { formatStay } from '#domain/referrals'
import { QueuedMail } from '#services/mail_queue'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'

/** Asks the team if somebody who came through a referral is still there. */
export default class ReferralConfirmNotification extends QueuedMail {
  readonly queueName = 'referral_confirm'
  subject: string

  constructor(
    private to: string[],
    private reward: { referralId: number; job: string; stayDays: number }
  ) {
    super()
    this.subject = `Is the person you hired still there? A referral for "${reward.job}"`
  }

  toQueue() {
    return { referralId: this.reward.referralId }
  }

  static async fromQueue({ referralId }: { referralId: number }) {
    const referral = await Referral.query()
      .where('id', referralId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    // Answered in the meantime, or not hired any more.
    if (referral?.status !== 'waiting') return null
    const { job } = referral.application
    if (job.company.isSuspended) return null
    const team = await mailAddressesOf(
      job.companyId,
      'applications',
      { jobId: job.id },
      { needs: 'rewards.manage' }
    )
    if (!team.length) return null
    return new ReferralConfirmNotification(team, {
      referralId,
      job: job.title,
      stayDays: referral.stayDays,
    })
  }

  prepare() {
    const data = {
      job: this.reward.job,
      time: formatStay(this.reward.stayDays),
      url: absoluteUrl('/employer/referrals'),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/referral_confirm', data)
      .textView('emails/referral_confirm_text', data)
  }
}
