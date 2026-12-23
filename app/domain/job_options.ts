/**
 * The fixed lists a job advert chooses from. Shared by the validators, the
 * search filters and the React pages, so the labels live in one place.
 */

export const JOB_STATUSES = ['draft', 'published', 'closed', 'expired'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export const EMPLOYMENT_TYPES = {
  full_time: 'Full time',
  part_time: 'Part time',
  contract: 'Contract',
  temporary: 'Temporary',
  internship: 'Internship',
} as const
export type EmploymentType = keyof typeof EMPLOYMENT_TYPES

export const SENIORITIES = {
  junior: 'Junior',
  mid: 'Mid level',
  senior: 'Senior',
  lead: 'Lead',
} as const
export type Seniority = keyof typeof SENIORITIES

export const REMOTE_POLICIES = {
  onsite: 'On site',
  hybrid: 'Hybrid',
  remote: 'Remote',
} as const
export type RemotePolicy = keyof typeof REMOTE_POLICIES

/** "Berlin", "Hybrid", "Full time", "Senior": the line under the title of an advert. */
export function jobFacts(job: {
  location: string | null
  remotePolicy: RemotePolicy
  employmentType: EmploymentType
  seniority: Seniority
}) {
  return [
    job.location,
    REMOTE_POLICIES[job.remotePolicy],
    EMPLOYMENT_TYPES[job.employmentType],
    SENIORITIES[job.seniority],
  ].filter(Boolean)
}

export const CURRENCIES = ['EUR', 'GBP', 'USD', 'CHF', 'RON', 'PLN', 'SEK'] as const
export type Currency = (typeof CURRENCIES)[number]

export const SALARY_PERIODS = {
  year: 'per year',
  month: 'per month',
  hour: 'per hour',
} as const
export type SalaryPeriod = keyof typeof SALARY_PERIODS

export const ADVERT_DAYS = { min: 7, max: 90, default: 30 } as const

export function keysOf<T extends Record<string, string>>(record: T) {
  return Object.keys(record) as Array<keyof T & string>
}
