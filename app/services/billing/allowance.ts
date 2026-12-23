import { createHmac } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import env from '#start/env'
import BillingAccount from '#models/billing_account'
import BillingNotification from '#mails/billing_notification'
import { monthOf, monthRange } from '#domain/llm_usage'
import { NO_LIMIT, decide, standingOf, type Allowance, type Limited } from '#domain/plans'
import { hasTalentFilters, talentSearchQuery, type TalentSearch } from '#domain/talent_search'
import { billing } from '#services/billing/registry'

/**
 * May this company do that, and if not, why? The one place to ask. Without a
 * provider for plans everything is allowed, and the house company has no
 * limits.
 *
 * In a transaction the company's row stays locked until it ends, so two clicks
 * at the same moment cannot both take the last place: ask first, then store,
 * in the same one. The company is locked before anything that belongs to it.
 * Without a transaction the answer is only good for showing it.
 */
export async function allowance(
  companyId: number,
  what: Limited,
  options: {
    trx?: TransactionClientContract
    /** An advert that is not counted, because it is the one in question. */
    exceptJob?: number
  } = {}
): Promise<Allowance> {
  const inUse = billing()
  if (!inUse) return NO_LIMIT
  const { trx, exceptJob } = options
  const client = trx ?? db
  if (await isHouse(companyId, trx)) return NO_LIMIT

  const now = new Date()
  const { provider, plans } = inUse
  const account = await BillingAccount.query(trx ? { client: trx } : undefined)
    .where({ company_id: companyId, provider: provider.name, test: provider.test })
    .first()
  const used = await COUNT[what](companyId, client, now, exceptJob)
  const subscription = {
    status: account?.status ?? null,
    unpaidSince: account?.unpaidSince?.toJSDate() ?? null,
  }
  return decide({
    what,
    used,
    plans,
    plan: account?.plan ?? null,
    standing: standingOf(subscription, now),
    now,
  })
}

/** Reads the company's row, and locks it in a transaction. */
async function isHouse(id: number, trx?: TransactionClientContract): Promise<boolean> {
  if (!trx) {
    const row = await db.from('companies').where('id', id).select('is_house').first()
    return row?.is_house ?? false
  }
  // Not FOR UPDATE: whatever else is stored for the company may go on.
  const { rows } = await trx.rawQuery(
    'SELECT is_house FROM companies WHERE id = ? FOR NO KEY UPDATE',
    [id]
  )
  return rows[0]?.is_house ?? false
}

type Client = TransactionClientContract | typeof db
type Count = (companyId: number, client: Client, now: Date, exceptJob?: number) => Promise<number>

async function total(query: { count: (what: string) => any }) {
  const row = await query.count('* as total').first()
  return Number(row.total)
}

/** From what is there already, so a counter cannot get out of step. */
const COUNT: Record<Limited, Count> = {
  // Hidden ones too: they are open as soon as the moderator changes their mind.
  open_adverts: (companyId, client, now, exceptJob) =>
    total(
      client
        .from('jobs')
        .where({ company_id: companyId, status: 'published' })
        .where('expires_at', '>', now)
        .whereNot('id', exceptJob ?? 0)
    ),

  // Counted when it is sent out, because from then on it may be taken. Inviting
  // somebody again makes no new row. Those promised to people in the talent
  // pool who have not answered count as well.
  interviews: async (companyId, client, now) => {
    const { from, to } = monthRange(monthOf(now))
    const sent = await total(
      client
        .from('interviews as i')
        .join('applications as a', 'a.id', 'i.application_id')
        .join('jobs as j', 'j.id', 'a.job_id')
        .where('j.company_id', companyId)
        .where('i.created_at', '>=', from)
        .where('i.created_at', '<', to)
    )
    const promised = await total(
      client
        .from('contact_requests')
        .where({ company_id: companyId, status: 'pending', kind: 'interview' })
        .where('expires_at', '>', now)
        .where('created_at', '>=', from)
    )
    return sent + promised
  },

  talent_searches: (companyId, client, now) =>
    total(client.from('talent_search_uses').where({ company_id: companyId, month: monthOf(now) })),
}

/* ------------------------------------------------------- the talent pool */

/**
 * Counts a search in the talent pool. Answers why it cannot be made, or null.
 * The same search counts once a month: turning a page, going back or looking
 * again tomorrow costs nothing. The list without any filter is no search.
 */
export async function countSearch(companyId: number, search: TalentSearch): Promise<string | null> {
  if (!billing() || !hasTalentFilters(search)) return null
  const row = { company_id: companyId, month: monthOf(new Date()), search: fingerprint(search) }
  // Without a lock first, for the pages of a search that has been counted.
  if (await db.from('talent_search_uses').where(row).first()) return null
  return db.transaction(async (trx) => {
    const { allowed, why } = await allowance(companyId, 'talent_searches', { trx })
    if (await trx.from('talent_search_uses').where(row).first()) return null
    if (!allowed) return why
    await trx.table('talent_search_uses').insert({ ...row, created_at: new Date() })
    return null
  })
}

/** Recognises a search without keeping what somebody was looking for. */
function fingerprint(search: TalentSearch) {
  const skills = search.skills.map((skill) => skill.toLowerCase()).sort()
  const query = talentSearchQuery({ ...search, q: search.q.toLowerCase(), skills, page: 1 })
  return createHmac('sha256', env.get('APP_KEY')).update(query).digest('hex')
}

/* ----------------------------------------- interviews that did not go out */

/**
 * An advert invites everybody who applies, and the month's interviews are used:
 * nobody clicked, so nobody saw a message. The owners get one email a month.
 */
export async function tellOfHeldInterviews(companyId: number) {
  const claimed = await db.rawQuery(
    `INSERT INTO interview_limit_notices (company_id, month, sent_at) VALUES (?, ?, now())
     ON CONFLICT DO NOTHING`,
    [companyId, monthOf(new Date())]
  )
  if (claimed.rowCount === 0) return
  const message = await BillingNotification.about(companyId, 'interviews_held')
  if (message) await mail.sendLater(message)
}
