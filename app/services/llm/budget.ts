import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import Company from '#models/company'
import User from '#models/user'
import LlmBudgetNotification from '#mails/llm_budget_notification'
import {
  budgetLevel,
  monthOf,
  monthRange,
  moneyText,
  resetText,
  type BudgetLevel,
} from '#domain/llm_usage'

/**
 * What a company may use of the site's models in a calendar month. Calls to
 * the company's own model are counted, but not here.
 *
 * The sum is read before a call and grows after it, without a lock, so calls
 * that run at the same moment can all start below the limit. How far that
 * can go is worked out in docs/llm-usage.md.
 */
export type Budget = {
  month: string
  /** Null is no limit. */
  amount: number | null
  isDefault: boolean
  spent: number
  level: BudgetLevel
}

export async function budgetOf(companyId: number, now = new Date()): Promise<Budget> {
  const month = monthOf(now)
  const { from, to } = monthRange(month)
  const rows = await db
    .from('llm_budgets')
    .where('company_id', companyId)
    .orWhereNull('company_id')
    .select('company_id', 'amount')
  const row = rows.find((item) => item.company_id !== null) ?? rows[0]
  const used = await db
    .from('llm_calls')
    .where('company_id', companyId)
    .where('own_connection', false)
    .where('created_at', '>=', from)
    .where('created_at', '<', to)
    .sum('cost as cost')
    .first()

  const amount = row?.amount === null || row?.amount === undefined ? null : Number(row.amount)
  const spent = Number(used?.cost ?? 0)
  return {
    month,
    amount,
    isDefault: !row || row.company_id === null,
    spent,
    level: budgetLevel(spent, amount),
  }
}

/** The amount all companies have that have none of their own. */
export async function defaultBudget(): Promise<number | null> {
  const row = await db.from('llm_budgets').whereNull('company_id').first()
  return row?.amount === null || row?.amount === undefined ? null : Number(row.amount)
}

/** Null as the company is the default. `amount` null is no limit. */
export async function setBudget(companyId: number | null, amount: number | null) {
  await db.rawQuery(
    `insert into llm_budgets (company_id, amount, updated_at) values (?, ?, ?)
     on conflict (coalesce(company_id, 0))
     do update set amount = excluded.amount, updated_at = excluded.updated_at`,
    [companyId, amount, new Date()] as any[]
  )
}

/** Back to the default. */
export async function removeBudget(companyId: number) {
  await db.from('llm_budgets').where('company_id', companyId).delete()
}

export async function budgetIsReached(companyId: number) {
  const budget = await budgetOf(companyId)
  if (budget.level !== 'reached') return false
  // The first one to be stopped tells the owners, for a budget that was
  // lowered: no call would do it any more.
  await notice(companyId, budget)
  return true
}

/** Tells the owners when most or all of the budget is used. */
export async function noticeBudget(companyId: number) {
  await notice(companyId, await budgetOf(companyId))
}

/**
 * One email per month, level and amount: the row is the right to send it, so
 * calls that end at the same moment do not send two. A budget of nothing
 * needs no email, it was meant that way.
 */
async function notice(companyId: number, budget: Budget) {
  const { level, amount, month, spent } = budget
  if (level === 'ok' || !amount) return
  const claimed = await db.rawQuery(
    `insert into llm_budget_notices (company_id, month, level, amount, sent_at)
     values (?, ?, ?, ?, ?) on conflict do nothing`,
    [companyId, month, level, amount, new Date()]
  )
  if (claimed.rowCount === 0) return

  const company = await Company.findOrFail(companyId)
  const owners = await User.query()
    .whereIn('id', (q) =>
      q
        .from('company_members')
        .where('company_id', companyId)
        .where('role', 'owner')
        .select('user_id')
    )
    .select('email')
  if (owners.length === 0) return
  await mail.sendLater(
    new LlmBudgetNotification(
      owners.map((owner) => owner.email),
      {
        company: company.name,
        reached: level === 'reached',
        spent: moneyText(spent),
        budget: moneyText(amount),
        resetsOn: resetText(month),
      }
    )
  )
}
