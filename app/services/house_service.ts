import db from '@adonisjs/lucid/services/db'
import type { Infer } from '@vinejs/vine/types'
import Company from '#models/company'
import type User from '#models/user'
import { TEAM_MAIL_KEYS, type TeamMail } from '#domain/house'
import { houseCompany } from '#services/company_people'
import type { companyValidator } from '#validators/company'

/**
 * Sets up the house company. Answers null when there is one already, also
 * when another admin was quicker by a moment.
 */
export async function createHouseCompany(data: Infer<typeof companyValidator>) {
  if (await houseCompany()) return null
  try {
    return await Company.create({
      name: data.name,
      slug: await Company.uniqueSlug(data.name),
      website: data.website ?? null,
      location: data.location ?? null,
      about: data.about ?? null,
      isHouse: true,
    })
  } catch (error) {
    const { code, constraint } = error as { code?: string; constraint?: string }
    if (code === '23505' && constraint === 'companies_one_house_idx') return null
    throw error
  }
}

/** The topics this admin gets mail about. */
export async function houseMailOf(user: User): Promise<TeamMail[]> {
  const rows = await db.from('house_mail_mutes').where('user_id', user.id).select('topic')
  const muted = new Set(rows.map((row) => row.topic as string))
  return TEAM_MAIL_KEYS.filter((topic) => !muted.has(topic))
}

export async function saveHouseMail(user: User, topics: TeamMail[]) {
  const muted = TEAM_MAIL_KEYS.filter((topic) => !topics.includes(topic))
  await db.transaction(async (trx) => {
    // One form at a time, or two of them could insert the same row.
    await trx.from('users').where('id', user.id).forUpdate().select('id')
    await trx.from('house_mail_mutes').where('user_id', user.id).delete()
    if (muted.length) {
      await trx
        .table('house_mail_mutes')
        .multiInsert(muted.map((topic) => ({ user_id: user.id, topic })))
    }
  })
}
