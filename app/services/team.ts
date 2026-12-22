import User from '#models/user'
import type { MemberRole } from '#models/company_member'

/** The addresses of a company's team, or of its owners, as it is now. */
export async function teamEmails(companyId: number, role?: MemberRole): Promise<string[]> {
  const team = await User.query()
    .whereIn('id', (q) => {
      q.from('company_members').where('company_id', companyId).select('user_id')
      if (role) q.where('role', role)
    })
    .orderBy('id')
    .select('email')
  return team.map((member) => member.email)
}
