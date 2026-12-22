import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import IdentityVerification from '#models/identity_verification'
import Job from '#models/job'
import User from '#models/user'
import type { NameMatch } from '#domain/identity'

/**
 * One advert that asks for identity checks, and two applicants who had one,
 * by the test provider. Nothing of it shows unless IDENTITY_PROVIDER=mock.
 */
export async function seedIdentityDemo(trx: TransactionClientContract) {
  const job = await Job.query({ client: trx })
    .where('title', 'Senior Backend Engineer (TypeScript)')
    .firstOrFail()
  job.asksIdentity = true
  await job.save()

  // candidate@example.com is left out, to have someone to try the check with.
  const outcomes: Array<[string, NameMatch]> = [
    ['tom.okafor@example.com', 'matches'],
    ['priya.nair@example.com', 'differs'],
  ]
  for (const [email, nameMatch] of outcomes) {
    const user = await User.query({ client: trx }).where('email', email).firstOrFail()
    const reference = randomUUID()
    await IdentityVerification.create(
      {
        userId: user.id,
        provider: 'mock',
        reference,
        providerSessionId: `mock_${reference}`,
        status: 'verified',
        nameMatch,
        verifiedAt: DateTime.now().minus({ months: 1 }),
      },
      { client: trx }
    )
  }
}
