import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CandidateProfile from '#models/candidate_profile'
import ContactRequest from '#models/contact_request'
import Job from '#models/job'
import User from '#models/user'
import { CONTACT_LIMITS } from '#domain/contact_requests'
import { saveTalentSettings, switchOn } from '#services/talent_service'

const people = [
  {
    email: 'candidate@example.com',
    country: 'NL',
    showEmployers: false,
    // With a few things in it that companies do not get to read.
    summary:
      'I like APIs that are dull to run. At Meridian Bikes I own the booking service, from the schema to the alerts.\n\nCode samples: github.com/casey-candidate, or write to casey@example.com.',
  },
  { email: 'mira.ionescu@example.com', country: 'RO', showEmployers: false },
  { email: 'tom.okafor@example.com', country: 'GB', showEmployers: true },
]

/**
 * Three candidates who let companies find them, one of them with a request
 * waiting for an answer.
 */
export async function seedTalentPool(trx: TransactionClientContract) {
  const find = (email: string) => User.query({ client: trx }).where('email', email).firstOrFail()

  for (const { email, summary, ...settings } of people) {
    const user = await find(email)
    if (summary) {
      await CandidateProfile.query({ client: trx }).where('user_id', user.id).update({ summary })
    }
    await saveTalentSettings(user, settings, trx)
    await switchOn(user, trx)
  }

  const casey = await find('candidate@example.com')
  const erin = await find('employer@example.com')
  const job = await Job.query({ client: trx })
    .withScopes((scopes) => scopes.listed())
    .whereHas('company', (q) => q.where('slug', 'tidewater-health'))
    .where('title', 'Site Reliability Engineer')
    .firstOrFail()
  await ContactRequest.create(
    {
      candidateId: casey.id,
      companyId: job.companyId,
      jobId: job.id,
      requestedById: erin.id,
      message:
        'Your work on the booking service sounds close to what we do: clinics book through our API all day, and it must never be down. Would you have half an hour next week?',
      status: 'pending',
      expiresAt: DateTime.now().plus({ days: CONTACT_LIMITS.answerDays }),
    },
    { client: trx }
  )
}
