import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CompanyMember from '#models/company_member'
import ContactRequest from '#models/contact_request'
import Job from '#models/job'
import User from '#models/user'
import { CONTACT_LIMITS } from '#domain/contact_requests'

/** An invitation to apply that waits for candidate@example.com. */
export async function seedInvitation(trx: TransactionClientContract) {
  const casey = await User.query({ client: trx })
    .where('email', 'candidate@example.com')
    .firstOrFail()
  const job = await Job.query({ client: trx }).where('title', 'Full Stack Developer').firstOrFail()
  const owner = await CompanyMember.query({ client: trx })
    .where('company_id', job.companyId)
    .firstOrFail()
  await ContactRequest.create(
    {
      candidateId: casey.id,
      companyId: job.companyId,
      jobId: job.id,
      kind: 'apply',
      requestedById: owner.userId,
      message:
        'We are four developers and look for a fifth who knows both ends. You have run a service on Node.js and PostgreSQL, which is most of what we do. Would you like to apply?',
      status: 'pending',
      expiresAt: DateTime.now().plus({ days: CONTACT_LIMITS.answerDays }),
    },
    { client: trx }
  )
}
