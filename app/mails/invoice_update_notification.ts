import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Invoice from '#models/invoice'
import { formatMoney } from '#domain/hourly_pay'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/** What there is to say about an invoice, and to whom. */
export type InvoiceNews =
  | 'issued'
  | 'credited'
  | 'paid_outside'
  | 'paid_outside_undone'
  | 'payment_failed'
  | 'payout_sent'
  | 'payout_waiting'

const SUBJECTS: Record<InvoiceNews, (label: string) => string> = {
  issued: (label) => `Invoice ${label}`,
  credited: (label) => `Credit note ${label}`,
  paid_outside: (label) => `Invoice ${label} is marked as paid`,
  paid_outside_undone: (label) => `Invoice ${label} is not paid after all`,
  payment_failed: (label) => `The payment for invoice ${label} has failed`,
  payout_sent: (label) => `Your money for invoice ${label} is on its way`,
  payout_waiting: (label) => `Your money for invoice ${label} waits for you`,
}

/** Tells the other side of an invoice what has happened to it. */
export default class InvoiceUpdateNotification extends QueuedMail {
  readonly queueName = 'invoice_update'
  subject: string

  constructor(
    private to: { addresses: string[]; userId: number | null; side: 'company' | 'contractor' },
    private invoice: Pick<
      Invoice,
      'id' | 'label' | 'companyName' | 'title' | 'currency' | 'subtotal' | 'total' | 'test'
    >,
    private news: InvoiceNews,
    private amount: string
  ) {
    super()
    this.subject = SUBJECTS[news](invoice.label)
  }

  get userId() {
    return this.to.userId
  }

  toQueue() {
    return { invoiceId: this.invoice.id, news: this.news }
  }

  /** Null when it is not so any more, or there is nobody to tell. */
  static async about(id: number, news: InvoiceNews, trx?: TransactionClientContract) {
    const invoice = await Invoice.query(trx ? { client: trx } : undefined)
      .where('id', id)
      .preload('contractor')
      .preload('payouts')
      .first()
    if (!invoice || !stillSo(invoice, news)) return null

    const contractor = invoice.contractor
    // An invoice the contractor made is news for the company, and the other way round.
    const forCompany =
      news === 'payment_failed' ||
      (news === 'issued' && invoice.issuedById !== null && invoice.issuedById === contractor?.id)
    const addresses = forCompany
      ? await mailAddressesOf(invoice.companyId, 'work', 'company', { needs: 'invoices.issue' })
      : contractor
        ? [contractor.email]
        : []
    if (!addresses.length) return null
    const share = news === 'payout_sent' || news === 'payout_waiting'
    return new InvoiceUpdateNotification(
      {
        addresses,
        userId: forCompany ? null : contractor.id,
        side: forCompany ? 'company' : 'contractor',
      },
      invoice,
      news,
      formatMoney(Math.abs(share ? invoice.subtotal : invoice.total), invoice.currency)
    )
  }

  static fromQueue({ invoiceId, news }: { invoiceId: number; news: InvoiceNews }) {
    return InvoiceUpdateNotification.about(invoiceId, news)
  }

  prepare() {
    const { invoice, news, amount } = this
    const data = {
      news,
      amount,
      label: invoice.label,
      title: invoice.title,
      company: invoice.companyName,
      test: invoice.test,
      side: this.to.side,
      url: absoluteUrl(
        news === 'payout_waiting'
          ? '/work/invoices'
          : `${this.to.side === 'company' ? '/employer/work' : '/work'}/invoices/${invoice.id}`
      ),
    }
    this.message
      .to(this.to.addresses[0])
      .bcc(this.to.addresses.slice(1))
      .htmlView('emails/invoice_update', data)
      .textView('emails/invoice_update_text', data)
  }
}

function stillSo(invoice: Invoice, news: InvoiceNews) {
  if (news === 'issued' || news === 'payment_failed') return invoice.status === 'open'
  if (news === 'paid_outside') return invoice.paidHow === 'outside'
  if (news === 'paid_outside_undone') return invoice.status === 'open'
  if (news === 'payout_waiting') {
    return invoice.payouts.some(
      ({ status, problem }) =>
        status === 'waiting' && (problem === 'identity' || problem === 'account')
    )
  }
  return true
}
