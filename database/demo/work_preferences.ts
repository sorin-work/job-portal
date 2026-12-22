import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CandidatePreference from '#models/candidate_preference'
import User from '#models/user'
import { sharedPreferences } from '#domain/availability'

type Demo = Pick<
  CandidatePreference,
  | 'openToWork'
  | 'hoursPerWeek'
  | 'minPay'
  | 'minPayCurrency'
  | 'minPayPeriod'
  | 'shareMinPay'
  | 'employmentTypes'
  | 'remotePolicies'
  | 'timeZone'
  | 'workPermits'
> & { email: string; startsInDays: number }

/**
 * One minimum pay is shared and one is private, to compare on the
 * employer's side. Jonas and the others have not answered.
 */
const demoPreferences: Demo[] = [
  {
    email: 'candidate@example.com',
    openToWork: true,
    startsInDays: 30,
    hoursPerWeek: 36,
    minPay: 70_000,
    minPayCurrency: 'EUR',
    minPayPeriod: 'year',
    shareMinPay: false,
    employmentTypes: ['full_time'],
    remotePolicies: ['remote', 'hybrid'],
    timeZone: 'Europe/Amsterdam',
    workPermits: [{ country: 'EU', needed: false }],
  },
  {
    email: 'tom.okafor@example.com',
    openToWork: true,
    startsInDays: -10,
    hoursPerWeek: 24,
    minPay: 60,
    minPayCurrency: 'EUR',
    minPayPeriod: 'hour',
    shareMinPay: true,
    employmentTypes: ['contract', 'part_time'],
    remotePolicies: ['remote'],
    timeZone: 'Europe/London',
    workPermits: [
      { country: 'GB', needed: false },
      { country: 'EU', needed: true },
    ],
  },
  {
    email: 'priya.nair@example.com',
    openToWork: true,
    startsInDays: 90,
    hoursPerWeek: 40,
    minPay: null,
    minPayCurrency: null,
    minPayPeriod: null,
    shareMinPay: false,
    employmentTypes: ['full_time'],
    remotePolicies: ['hybrid', 'onsite'],
    timeZone: 'Europe/Amsterdam',
    workPermits: [],
  },
]

/** Preferences of some demo candidates, and the copy on their applications. */
export async function seedWorkPreferences(trx: TransactionClientContract) {
  for (const { email, startsInDays, ...data } of demoPreferences) {
    const user = await User.findByOrFail('email', email, { client: trx })
    const preference = await CandidatePreference.create(
      { ...data, userId: user.id, availableFrom: DateTime.now().plus({ days: startsInDays }) },
      { client: trx }
    )
    await Application.query({ client: trx })
      .where('candidate_id', user.id)
      .update({ preferences: JSON.stringify(sharedPreferences(preference.answers)) })
  }
}
