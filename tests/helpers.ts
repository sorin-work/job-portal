import { DateTime } from 'luxon'
import User, { type UserRole } from '#models/user'
import Company from '#models/company'
import CompanyMember, { type MemberRole } from '#models/company_member'
import Job from '#models/job'
import Application from '#models/application'
import { renderMarkdown } from '#domain/markdown'
import { slugify } from '#domain/slug'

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

export async function addMember(company: Company, role: MemberRole = 'member') {
  const user = await createUser({ role: 'employer' })
  await CompanyMember.create({ companyId: company.id, userId: user.id, role })
  return user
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
