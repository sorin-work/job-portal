import { DateTime } from 'luxon'
import User, { type UserRole } from '#models/user'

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
