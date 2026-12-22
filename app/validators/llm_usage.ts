import vine from '@vinejs/vine'
import { LLM_BUDGET_MAX } from '#domain/llm_usage'

/** Dollars per month. */
const dollars = () => vine.number().range([0, LLM_BUDGET_MAX]).decimal([0, 2])

export const defaultBudgetValidator = vine.compile(
  vine.object({
    mode: vine.enum(['none', 'amount'] as const),
    dollars: dollars().optional().requiredWhen('mode', '=', 'amount'),
  })
)

export const companyBudgetValidator = vine.compile(
  vine.object({
    mode: vine.enum(['default', 'none', 'amount'] as const),
    dollars: dollars().optional().requiredWhen('mode', '=', 'amount'),
  })
)
