import { DateTime } from 'luxon'
import User, { type UserRole } from '#models/user'
import Company from '#models/company'
import CompanyMember, { type MemberRole } from '#models/company_member'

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
