import type CandidatePreference from '#models/candidate_preference'
import { sharedPreferences, type SharedPreferences } from '#domain/availability'

/**
 * The copy on an application, for the employer's pages. Field by field, so
 * a key that finds its way into the JSON column does not reach the page.
 */
export function serializeSharedPreferences(
  copy: SharedPreferences | null
): SharedPreferences | null {
  if (!copy) return null
  return {
    availableFrom: copy.availableFrom,
    hoursPerWeek: copy.hoursPerWeek,
    minPay: copy.minPay,
    employmentTypes: copy.employmentTypes,
    remotePolicies: copy.remotePolicies,
    timeZone: copy.timeZone,
    workPermits: copy.workPermits,
  }
}

/**
 * The profile's preferences for someone other than the candidate, such as a
 * talent pool. Whether the candidate agreed to be shown at all is for the
 * caller to check. Null when they are not open to work or have said nothing;
 * a private minimum pay looks like none.
 */
export function serializeOpenAvailability(
  preference: CandidatePreference | null
): SharedPreferences | null {
  if (!preference?.openToWork) return null
  return sharedPreferences(preference.answers)
}

/** For the candidate's own forms, private pay included. */
export function serializeOwnPreferences(preference: CandidatePreference | null) {
  return {
    openToWork: preference?.openToWork ?? false,
    answers: preference?.answers ?? null,
  }
}
