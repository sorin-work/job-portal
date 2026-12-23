import type Application from '#models/application'
import type { ApplicationStatus } from '#models/application'
import type Job from '#models/job'
import type { SharedPreferences } from '#domain/availability'
import type { EmploymentType, JobStatus, RemotePolicy, Seniority } from '#domain/job_options'
import { readSnapshot } from '#domain/profile'
import { absoluteUrl } from '#services/links'

/**
 * What the public API says about adverts and applications: field by field, so
 * that a new column stays inside until somebody decides otherwise. The test
 * "every column is decided about" in tests/functional/public_api.spec.ts asks
 * for that decision.
 *
 * The names are a promise to other people's programs. They are spelled out
 * here and in the tables below, so that renaming something of ours is a type
 * error in this file and not a surprise for them. Every field is also in
 * app/services/public_api/openapi.ts.
 */

const same = <Key extends string>(...keys: Key[]) =>
  Object.fromEntries(keys.map((key) => [key, key])) as { [Name in Key]: Name }

export const JOB_STATES = same<JobStatus>('draft', 'published', 'closed', 'expired')
export const WORKPLACES = same<RemotePolicy>('onsite', 'hybrid', 'remote')
export const LEVELS = same<Seniority>('junior', 'mid', 'senior', 'lead')
export const EMPLOYMENT = same<EmploymentType>(
  'full_time',
  'part_time',
  'contract',
  'temporary',
  'internship'
)
export const STAGE_NAMES = same<ApplicationStatus>(
  'new',
  'reviewing',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn'
)

/** For lists. Needs the tags and the company. */
export function jobSummary(job: Job) {
  return {
    id: job.id,
    title: job.title,
    state: JOB_STATES[job.status],
    /** Whether visitors find it right now. */
    listed: job.isOpen && job.hiddenAt === null && !job.company.isSuspended,
    url: absoluteUrl(job.path),
    location: job.location,
    workplace: WORKPLACES[job.remotePolicy],
    employment_type: EMPLOYMENT[job.employmentType],
    level: LEVELS[job.seniority],
    salary: job.salaryCurrency
      ? {
          min: job.salaryMin,
          max: job.salaryMax,
          currency: job.salaryCurrency,
          per: job.salaryPeriod,
        }
      : null,
    skills: job.skills.map(({ name, required, minYears }) => ({
      name,
      required,
      min_years: minYears,
    })),
    client: job.client,
    created_at: timestamp(job.createdAt)!,
    updated_at: timestamp(job.updatedAt ?? job.createdAt)!,
    published_at: timestamp(job.publishedAt),
    ends_at: timestamp(job.expiresAt),
    closed_at: timestamp(job.closedAt),
  }
}

/** One advert. Needs the questions as well. */
export function jobDetail(job: Job) {
  return {
    ...jobSummary(job),
    description: job.description,
    questions: job.questions.map(({ prompt, kind, required }) => ({
      question: prompt,
      kind,
      required,
    })),
  }
}

/**
 * Whether the answer holds what the candidate sent, and if not, why:
 *
 * - `erased`: they deleted their account. The other system has to do the same.
 * - `on_site_only`: they applied when the form did not say yet that the
 *   company may fetch the application into a system of its own.
 */
export type PersonalData = 'included' | 'erased' | 'on_site_only'

export function personalDataOf(application: Application): PersonalData {
  if (application.anonymisedAt) return 'erased'
  return application.fetchable ? 'included' : 'on_site_only'
}

/** For lists. */
export function applicationSummary(application: Application) {
  const personalData = personalDataOf(application)
  return {
    id: application.id,
    job_id: application.jobId,
    stage: STAGE_NAMES[application.status],
    applied_at: timestamp(application.createdAt)!,
    updated_at: timestamp(application.updatedAt ?? application.createdAt)!,
    withdrawn_at: timestamp(application.withdrawnAt),
    erased_at: timestamp(application.anonymisedAt),
    url: absoluteUrl(`/employer/applications/${application.id}`),
    personal_data: personalData,
    candidate:
      personalData === 'included'
        ? {
            name: application.candidateName,
            email: application.candidateEmail,
            phone: application.candidatePhone,
            headline: application.candidateHeadline,
          }
        : null,
  }
}

/**
 * One application: what the candidate sent. Needs the answers with their
 * questions.
 *
 * Left out on purpose: whatever only people of the company were to read
 * (interviews, scores, recordings, videos, code, how answers were written),
 * what the team thinks (notes, ratings), the identity check, a minimum pay,
 * also a shared one, and passed skill tests.
 */
export function applicationDetail(application: Application) {
  const summary = applicationSummary(application)
  const included = summary.personal_data === 'included'
  return {
    ...summary,
    cover_letter: included ? application.coverLetter : null,
    answers: included
      ? [...application.answers]
          .sort((a, b) => a.question.position - b.question.position)
          .map((answer) => ({ question: answer.question.prompt, answer: answer.answer }))
      : [],
    profile: included ? profile(application) : null,
    availability: included ? availability(application.preferences) : null,
    cv: included && application.cvPath ? { file_name: application.cvName ?? 'cv.pdf' } : null,
  }
}

function profile(application: Application) {
  const copy = readSnapshot(application.profileSnapshot)
  if (!copy) return null
  return {
    skills: copy.skills.map(({ name, level, years }) => ({ name, level, years })),
    experience: copy.experiences.map((job) => ({
      title: job.title,
      company: job.company,
      location: job.location,
      start_month: job.startMonth,
      end_month: job.endMonth,
      description: job.description,
    })),
    education: copy.educations.map((study) => ({
      school: study.school,
      degree: study.degree,
      field: study.field,
      start_year: study.startYear,
      end_year: study.endYear,
    })),
    // Without "confirmed": what that claims needs the words next to it on the site.
    links: (copy.links ?? []).map((link) => link.url),
  }
}

/** Without the minimum pay, even a shared one: it stays on the site, as with the CSV. */
function availability(preferences: SharedPreferences | null) {
  if (!preferences) return null
  return {
    available_from: preferences.availableFrom,
    hours_per_week: preferences.hoursPerWeek,
    employment_types: preferences.employmentTypes.map((type) => EMPLOYMENT[type]),
    workplaces: preferences.remotePolicies.map((policy) => WORKPLACES[policy]),
    time_zone: preferences.timeZone,
    work_permits: preferences.workPermits.map(({ country, needed }) => ({ country, needed })),
  }
}

function timestamp(value: { toJSDate(): Date } | null) {
  return value?.toJSDate().toISOString() ?? null
}
