import { BaseMail } from '@adonisjs/mail'
import { absoluteUrl } from '#services/links'

/** Tells the owners that most or all of the month's AI budget is used. */
export default class LlmBudgetNotification extends BaseMail {
  subject: string

  constructor(
    private to: string[],
    private budget: {
      company: string
      reached: boolean
      spent: string
      budget: string
      resetsOn: string
    }
  ) {
    super()
    this.subject = budget.reached
      ? `The AI budget of ${budget.company} is used up`
      : `${budget.company} has used most of its AI budget`
  }

  prepare() {
    const data = { ...this.budget, url: absoluteUrl('/employer/usage') }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/llm_budget', data)
      .textView('emails/llm_budget_text', data)
  }
}
