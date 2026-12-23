import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import Job from '#models/job'
import Referral from '#models/referral'
import ReferralLink from '#models/referral_link'
import ReferralOffer from '#models/referral_offer'
import User from '#models/user'

/**
 * Two adverts with a referral reward. The applicant with an offer for the
 * second one came through the link of candidate@example.com, so moving her to
 * "Hired" makes a reward.
 */
export async function seedDemoReferrals(trx: TransactionClientContract) {
  const jobCalled = (title: string) =>
    Job.query({ client: trx }).where('title', title).firstOrFail()
  const userCalled = (email: string) =>
    User.query({ client: trx }).where('email', email).firstOrFail()
  const terms = { amount: 1000, currency: 'EUR', stayDays: 90 }

  const backend = await jobCalled('Senior Backend Engineer (TypeScript)')
  const data = await jobCalled('Data Engineer')
  await ReferralOffer.createMany(
    [
      { jobId: backend.id, ...terms, amount: 1500 },
      { jobId: data.id, ...terms },
    ],
    { client: trx }
  )

  const casey = await userCalled('candidate@example.com')
  const mira = await userCalled('mira.ionescu@example.com')
  const link = await ReferralLink.create(
    { code: '5ca1ab1e0ddba11ca5cade45', jobId: data.id, userId: casey.id },
    { client: trx }
  )
  const application = await Application.query({ client: trx })
    .where({ job_id: data.id, candidate_id: mira.id })
    .firstOrFail()
  await Referral.create(
    { linkId: link.id, applicationId: application.id, ...terms, status: 'applied' },
    { client: trx }
  )
}
