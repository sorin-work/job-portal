import db from '@adonisjs/lucid/services/db'
import { LLM_PURPOSES } from '#domain/llm'
import {
  OUTCOMES_THAT_MAY_COST,
  addRows,
  budgetLevel,
  monthRange,
  type BudgetLevel,
  type UsageRow,
} from '#domain/llm_usage'
import { defaultBudget } from '#services/llm/budget'
import { escapeLike } from '#services/job_search_service'

/** Counted for the usage pages: numbers per month, never single calls. */

function countCalls(month: string) {
  const { from, to } = monthRange(month)
  const mayCost = OUTCOMES_THAT_MAY_COST.map(() => '?').join(', ')
  return db
    .from('llm_calls')
    .where('llm_calls.created_at', '>=', from)
    .where('llm_calls.created_at', '<', to)
    .count('* as calls')
    .sum('input_tokens as input_tokens')
    .sum('output_tokens as output_tokens')
    .sum('cost as cost')
    .select(
      db.raw("count(*) filter (where outcome <> 'answered') as failed"),
      db.raw(
        "count(*) filter (where outcome = 'answered' and (input_tokens is null or output_tokens is null)) as uncounted"
      ),
      db.raw(
        `count(*) filter (where cost is null and outcome in (${mayCost})) as unknown_cost`,
        OUTCOMES_THAT_MAY_COST
      )
    )
}

/** Sums of whole numbers arrive as text. */
function toRow(row: Record<string, unknown>): UsageRow {
  const orNull = (value: unknown) => (value === null ? null : Number(value))
  return {
    calls: Number(row.calls),
    failed: Number(row.failed),
    inputTokens: orNull(row.input_tokens),
    outputTokens: orNull(row.output_tokens),
    uncounted: Number(row.uncounted),
    cost: Number(row.cost ?? 0),
    unknownCost: Number(row.unknown_cost),
  }
}

const purposeLabel = (purpose: string) =>
  (LLM_PURPOSES as Record<string, string>)[purpose] ?? purpose

/** What one company used, by purpose: of the site's models, and of its own. */
export async function companyUsage(companyId: number, month: string) {
  const rows = await countCalls(month)
    .where('company_id', companyId)
    .groupBy('purpose', 'own_connection')
    .orderBy('purpose')
    .select('purpose', 'own_connection')
  const lines = (own: boolean) =>
    rows
      .filter((row) => row.own_connection === own)
      .map((row) => ({ label: purposeLabel(row.purpose), ...toRow(row) }))
  return { site: lines(false), own: lines(true) }
}

export type CompanyLine = UsageRow & {
  id: number
  name: string
  hasOwnModel: boolean
  /** Calls to its own model, which cost the site nothing. */
  ownCalls: number
  budget: number | null
  isDefault: boolean
  level: BudgetLevel
}

/**
 * The site's costs of a month. Companies are those that used something or
 * have a budget of their own, or those whose name fits the search.
 */
export async function siteUsage(month: string, search: string) {
  const [byPurpose, byConnection, byCompany, budgets, fallback] = await Promise.all([
    countCalls(month)
      .where('own_connection', false)
      .groupBy('purpose')
      .orderBy('purpose')
      .select('purpose'),
    countCalls(month)
      .where('own_connection', false)
      .groupBy('connection_name', 'model')
      .orderBy('connection_name')
      .orderBy('model')
      .select('connection_name', 'model'),
    countCalls(month)
      .groupBy('company_id', 'own_connection')
      .select('company_id', 'own_connection'),
    db.from('llm_budgets').whereNotNull('company_id').select('company_id', 'amount'),
    defaultBudget(),
  ])

  const budgetOfCompany = new Map(
    budgets.map((row) => [row.company_id, row.amount === null ? null : Number(row.amount)])
  )
  const known = new Set<number>(budgetOfCompany.keys())
  for (const row of byCompany) if (row.company_id !== null) known.add(row.company_id)
  const query = db
    .from('companies')
    .leftJoin('company_llm_connections as own', 'own.company_id', 'companies.id')
    .select('companies.id', 'companies.name', 'own.company_id as own_model')
    .orderBy('companies.name')
  if (search) {
    query.whereRaw("companies.name ILIKE ? ESCAPE '\\'", [`%${escapeLike(search)}%`]).limit(50)
  } else query.whereIn('companies.id', [...known])

  const used = (companyId: number | null, own: boolean) => {
    const row = byCompany.find(
      (item) => item.company_id === companyId && item.own_connection === own
    )
    return row ? toRow(row) : addRows([])
  }
  const found = await query
  const companies: CompanyLine[] = found.map(({ id, name, own_model: ownModel }) => {
    const row = used(id, false)
    const isDefault = !budgetOfCompany.has(id)
    const budget = isDefault ? fallback : budgetOfCompany.get(id)!
    return {
      ...row,
      id,
      name,
      hasOwnModel: ownModel !== null,
      ownCalls: used(id, true).calls,
      budget,
      isDefault,
      level: budgetLevel(row.cost, budget),
    }
  })

  return {
    purposes: byPurpose.map((row) => ({ label: purposeLabel(row.purpose), ...toRow(row) })),
    connections: byConnection.map((row) => ({
      label: `${row.connection_name} (${row.model})`,
      ...toRow(row),
    })),
    companies: companies.sort((a, b) => b.cost - a.cost),
    withoutCompany: used(null, false),
    defaultBudget: fallback,
  }
}
