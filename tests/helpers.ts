import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { getActiveTest } from '@japa/runner'
import User, { type UserRole } from '#models/user'
import Company from '#models/company'
import CompanyMember, { type MemberRole } from '#models/company_member'
import Job from '#models/job'
import Application from '#models/application'
import AuditLog from '#models/audit_log'
import Tag from '#models/tag'
import { renderMarkdown } from '#domain/markdown'
import { slugify } from '#domain/slug'
import { LLM_PURPOSE_KEYS, type LlmMessage, type LlmPurpose } from '#domain/llm'
import { setLlmStandIn } from '#services/llm/index'
import type { Team } from '#services/team_scope'
import { workOff } from '#services/background/worker'
import { queueFinishedInterviews } from '#services/scorecard_service'

let counter = 0

export async function createUser(
  overrides: Partial<{
    email: string
    fullName: string
    role: UserRole
    verified: boolean
    password: string
  }> = {}
) {
  counter += 1
  return User.create({
    email: overrides.email ?? `user${counter}-${Date.now()}@example.com`,
    fullName: overrides.fullName ?? `Test User ${counter}`,
    password: overrides.password ?? 'secret-password',
    role: overrides.role ?? 'candidate',
    emailVerifiedAt: overrides.verified === false ? null : DateTime.now(),
  })
}

/**
 * A company with one owner. Returns both, plus the membership.
 */
export async function createCompany(overrides: Partial<{ name: string; ownerEmail: string }> = {}) {
  counter += 1
  const name = overrides.name ?? `Company ${counter}`
  const company = await Company.create({ name, slug: await Company.uniqueSlug(name) })
  const owner = await createUser({ role: 'employer', email: overrides.ownerEmail })
  const membership = await CompanyMember.create({
    companyId: company.id,
    userId: owner.id,
    role: 'owner',
  })
  return { company, owner, membership }
}

export async function addMember(company: Company, role: MemberRole = 'recruiter') {
  const user = await createUser({ role: 'employer' })
  await CompanyMember.create({ companyId: company.id, userId: user.id, role })
  return user
}

/** Somebody who reaches everything of a company, for calling a service directly. */
export function wholeTeam(company: { id: number }): Team {
  return { company, membership: { id: null, reach: 'company', may: () => true } }
}

export async function createJob(
  company: Company,
  overrides: Partial<{
    title: string
    description: string
    status: Job['status']
    location: string | null
    remotePolicy: Job['remotePolicy']
    employmentType: Job['employmentType']
    seniority: Job['seniority']
    salaryMin: number | null
    salaryMax: number | null
    salaryCurrency: string | null
    publishedAt: DateTime | null
    expiresAt: DateTime | null
  }> = {}
) {
  const title = overrides.title ?? 'Backend Developer'
  const description =
    overrides.description ?? 'We are looking for someone to build and run our backend services.'
  const status = overrides.status ?? 'published'
  const published = status !== 'draft'
  return Job.create({
    companyId: company.id,
    title,
    slug: slugify(title),
    description,
    descriptionHtml: renderMarkdown(description),
    location: overrides.location === undefined ? 'Berlin' : overrides.location,
    remotePolicy: overrides.remotePolicy ?? 'hybrid',
    employmentType: overrides.employmentType ?? 'full_time',
    seniority: overrides.seniority ?? 'mid',
    salaryMin: overrides.salaryMin ?? null,
    salaryMax: overrides.salaryMax ?? null,
    salaryCurrency: overrides.salaryCurrency ?? null,
    salaryPeriod: overrides.salaryCurrency ? 'year' : null,
    status,
    advertDays: 30,
    publishedAt: overrides.publishedAt ?? (published ? DateTime.now().minus({ days: 1 }) : null),
    expiresAt: overrides.expiresAt ?? (published ? DateTime.now().plus({ days: 29 }) : null),
  })
}

export async function createApplication(
  job: Job,
  candidate?: User,
  status: Application['status'] = 'new'
) {
  const user = candidate ?? (await createUser())
  return Application.create({
    jobId: job.id,
    candidateId: user.id,
    candidateName: user.fullName,
    candidateEmail: user.email,
    coverLetter: 'Hello, I would like this job.',
    status,
  })
}

/**
 * Answers for the language model until the test ends. Queue one answer per
 * expected call: a string, an object (sent as JSON) or an error to throw,
 * such as `new LlmFailed('timeout')`. A call without a queued answer fails
 * the test's request, so no feature asks more often than the test knows.
 *
 *   const llm = fakeLlm()
 *   llm.answer('interview', 'What did you build?')
 *   ...
 *   assert.include(llm.calls[0].prompt, 'Berlin')
 *
 * Sound works the same: `llm.answer('transcription', 'What was said')`, and
 * for 'speech' a string that stands for the sound.
 *
 * `fakeLlm({ available: false })` is an app without a model; a list of
 * purposes makes only those available.
 */
export function fakeLlm(options: { available?: boolean | LlmPurpose[] } = {}) {
  const available = options.available ?? true
  const purposes = Array.isArray(available) ? available : available ? LLM_PURPOSE_KEYS : []
  const queues = new Map<LlmPurpose, Array<string | object>>()
  const calls: Array<{
    purpose: LlmPurpose
    system: string
    messages: LlmMessage[]
    maxTokens: number
    /** Instructions and messages in one string, for simple assertions. */
    prompt: string
  }> = []

  const fake = {
    calls,
    answer(purpose: LlmPurpose, ...answers: Array<string | object>) {
      queues.set(purpose, [...(queues.get(purpose) ?? []), ...answers])
      return fake
    },
    /** Called by itself when the test ends. */
    restore: () => setLlmStandIn(null),
  }

  const take = (purpose: LlmPurpose) => {
    const next = queues.get(purpose)?.shift()
    if (next === undefined) throw new Error(`fakeLlm() has no answer queued for "${purpose}"`)
    if (next instanceof Error) throw next
    return typeof next === 'string' ? next : JSON.stringify(next)
  }
  const heard = { system: '', messages: [], maxTokens: 0 }

  setLlmStandIn({
    available: (purpose) => purposes.includes(purpose),
    listen: async (fileName) => {
      calls.push({ purpose: 'transcription', ...heard, prompt: fileName })
      return take('transcription')
    },
    speak: async (text) => {
      calls.push({ purpose: 'speech', ...heard, prompt: text })
      return Buffer.from(take('speech'))
    },
    answer: async (purpose, { system, messages, maxTokens }) => {
      const prompt = [system, ...messages.map((message) => message.content)].join('\n\n')
      calls.push({ purpose, system, messages, maxTokens, prompt })
      return {
        text: take(purpose),
        truncated: false,
        usage: { inputTokens: 10, outputTokens: 5 },
      }
    },
  })
  getActiveTest()?.cleanup(fake.restore)
  return fake
}

/**
 * Does what a worker would do: runs every background job that is due, one
 * after the other, until none is left. Nothing runs in tests before this is
 * called. A later `at` brings retries forward. Answers what became of each,
 * with what the job returned.
 *
 *   await startCvImport(candidate.id)
 *   await drainJobs()
 */
export async function drainJobs(at?: DateTime) {
  return workOff(at?.toJSDate())
}

/** A round of the scheduler and of a worker. Answers how many cards were made. */
export async function scoreFinishedInterviews() {
  await queueFinishedInterviews()
  const results = await drainJobs()
  return results.filter(({ result }) => result === 'scored').length
}

/**
 * For tests that need connections of their own and so cannot be rolled back:
 * deletes what they committed. The log and the tags do not go with a company,
 * and other tests count them.
 */
export async function removeCommitted(companies: Company[], users: User[]) {
  const companyIds = companies.splice(0).map((company) => company.id)
  const userIds = users.splice(0).map((user) => user.id)
  await db.transaction(async (trx) => {
    const tags = [
      ...(await trx
        .from('job_tags')
        .whereIn('job_id', trx.from('jobs').whereIn('company_id', companyIds).select('id'))
        .select('tag_id')),
      ...(await trx.from('candidate_skills').whereIn('user_id', userIds).select('tag_id')),
    ]
    await AuditLog.query({ client: trx }).whereIn('company_id', companyIds).delete()
    await trx.from('companies').whereIn('id', companyIds).delete()
    await trx.from('users').whereIn('id', userIds).delete()
    // Belong to nobody. Kept again the next time a model is asked.
    await trx.from('llm_instructions').delete()
    await Tag.deleteUnused(
      tags.map((row) => row.tag_id),
      trx
    )
  })
}
