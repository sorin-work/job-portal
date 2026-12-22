import type { HttpContext } from '@adonisjs/core/http'
import Company from '#models/company'
import { costFromDollars, lastMonths, moneyText, parseMonth } from '#domain/llm_usage'
import { audit } from '#services/audit'
import {
  budgetOf,
  defaultBudget,
  noticeBudget,
  removeBudget,
  setBudget,
} from '#services/llm/budget'
import { siteUsage } from '#services/llm/usage_report'
import { companyBudgetValidator, defaultBudgetValidator } from '#validators/llm_usage'

const inWords = (amount: number | null) => (amount === null ? 'no limit' : moneyText(amount))

/** What the site's models cost, for whom, and how much each company may use. */
export default class AdminUsageController {
  async show({ inertia, request }: HttpContext) {
    const now = new Date()
    const month = parseMonth(request.input('month'), now)
    const q = String(request.input('q', '') ?? '')
      .trim()
      .slice(0, 100)
    return inertia.render('admin/usage', {
      month,
      months: lastMonths(now, 12),
      q,
      ...(await siteUsage(month, q)),
    })
  }

  async saveDefault(ctx: HttpContext) {
    const { request, response, session } = ctx
    const { mode, dollars } = await request.validateUsing(defaultBudgetValidator)
    const before = await defaultBudget()
    const amount = mode === 'amount' ? costFromDollars(dollars!) : null
    await setBudget(null, amount)
    await audit(ctx, 'admin.llm_budget', {
      meta: { for: 'default', before: inWords(before), now: inWords(amount) },
    })
    session.flash('success', `Companies without a budget of their own: ${inWords(amount)}.`)
    return response.redirect().back()
  }

  async saveCompany(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const company = await Company.findOrFail(Number(params.id) || 0)
    const { mode, dollars } = await request.validateUsing(companyBudgetValidator)
    const before = await budgetOf(company.id)
    if (mode === 'default') await removeBudget(company.id)
    else await setBudget(company.id, mode === 'amount' ? costFromDollars(dollars!) : null)
    const now = await budgetOf(company.id)
    await audit(ctx, 'admin.llm_budget', {
      companyId: company.id,
      meta: { before: inWords(before.amount), now: inWords(now.amount) },
    })
    // A lower one can be used up, or nearly, as it is set.
    await noticeBudget(company.id)
    session.flash('success', `AI budget of ${company.name} per month: ${inWords(now.amount)}.`)
    return response.redirect().back()
  }
}
