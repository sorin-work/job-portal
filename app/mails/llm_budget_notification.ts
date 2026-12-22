import Company from '#models/company'
import { moneyText, monthOf, resetText, type BudgetLevel } from '#domain/llm_usage'
import { peopleOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { budgetOf, type Budget } from '#services/llm/budget'
import { QueuedMail } from '#services/mail_queue'

/** Tells the owners that most or all of the month's AI budget is used. */
export default class LlmBudgetNotification extends QueuedMail {
  readonly queueName = 'llm_budget'
  subject: string

  constructor(
    private to: string[],
    private company: Company,
    private budget: Budget
  ) {
    super()
    this.subject =
      budget.level === 'reached'
        ? `The AI budget of ${company.name} is used up`
        : `${company.name} has used most of its AI budget`
  }

  toQueue() {
    return { companyId: this.company.id, month: this.budget.month, level: this.budget.level }
  }

  static async fromQueue(data: { companyId: number; month: string; level: BudgetLevel }) {
    const { companyId, month, level } = data
    if (month !== monthOf(new Date())) return null
    const company = await Company.find(companyId)
    if (!company) return null
    const budget = await budgetOf(companyId)
    // Raised since, or used up: then there is nothing to say, or another email says it.
    if (budget.level !== level) return null
    const owners = await ownersOf(companyId)
    return owners.length ? new LlmBudgetNotification(owners, company, budget) : null
  }

  prepare() {
    const { level, spent, amount, month } = this.budget
    const data = {
      company: this.company.name,
      reached: level === 'reached',
      spent: moneyText(spent),
      budget: moneyText(amount!),
      resetsOn: resetText(month),
      url: absoluteUrl('/employer/usage'),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/llm_budget', data)
      .textView('emails/llm_budget_text', data)
  }
}

export async function ownersOf(companyId: number) {
  const people = await peopleOf(companyId)
  return people.filter(({ role }) => role === 'owner').map(({ email }) => email)
}
