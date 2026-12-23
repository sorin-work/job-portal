import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import User from '#models/user'
import { calendarDate } from '#domain/availability'
import { USUAL_CHOICE, dayAfter } from '#domain/shared_profile'
import { createShare } from '#services/profile_sharing'

/** A link of Priya's with a passed test on it, among things she says herself. */
export async function seedDemoShare(trx: TransactionClientContract) {
  const priya = await User.query({ client: trx })
    .where('email', 'priya.nair@example.com')
    .firstOrFail()
  const share = await createShare(
    priya.id,
    {
      name: 'For the agency',
      shows: { ...USUAL_CHOICE, name: 'full', experience: true, education: true, tests: true },
      line: 'You reach me best in the afternoon: priya.nair@example.com',
      endsOn: dayAfter(calendarDate(), 60),
    },
    trx
  )
  await share.merge({ visits: 4 }).save()
}
