import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Invoice from '#models/invoice'
import User from '#models/user'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export const MONEY_PROBLEMS = {
  amount: 'The sum that was paid is not the sum on the invoice.',
  second: 'Money has come in for an invoice that was not open any more.',
  refund: 'There is a refund, or one has changed.',
  dispute: 'The bank of the company disputes the payment, or there is news about that.',
  payout_failed: 'The provider refused to send the money to the contractor.',
  payout_mismatch: 'The transfer at the provider is not the one this site asked for.',
  payout_reversed: 'Money was taken back from the contractor at the provider.',
} as const

export type MoneyProblem = keyof typeof MONEY_PROBLEMS

/** Tells the admins that the money for an invoice needs a person. Names nobody. */
export default class MoneyProblemNotification extends QueuedMail {
  readonly queueName = 'money_problem'
  subject: string

  constructor(
    private to: string[],
    private invoice: { id: number; label: string },
    private why: MoneyProblem
  ) {
    super()
    this.subject = `Invoice ${invoice.label} needs an admin`
  }

  toQueue() {
    return { invoiceId: this.invoice.id, why: this.why }
  }

  static async about(id: number, why: MoneyProblem, trx?: TransactionClientContract) {
    const options = trx ? { client: trx } : undefined
    const invoice = await Invoice.find(id, options)
    const admins = await User.query(options).where('role', 'admin').orderBy('id')
    if (!invoice || !admins.length) return null
    return new MoneyProblemNotification(
      admins.map(({ email }) => email),
      invoice,
      why
    )
  }

  static fromQueue({ invoiceId, why }: { invoiceId: number; why: MoneyProblem }) {
    return MoneyProblemNotification.about(invoiceId, why)
  }

  prepare() {
    const data = {
      label: this.invoice.label,
      what: MONEY_PROBLEMS[this.why],
      url: absoluteUrl('/admin/money'),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/money_problem', data)
      .textView('emails/money_problem_text', data)
  }
}
