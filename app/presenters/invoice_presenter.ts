import type Invoice from '#models/invoice'
import { payoutText, type InvoiceStatus } from '#domain/invoices'
import type { Draft } from '#services/invoice_service'

export type Side = 'company' | 'contractor'

const isLive = ({ status }: { status: string }) => status !== 'reversed' && status !== 'cancelled'

/** One line of a list. Each side sees the name of the other. */
export function invoiceRow(invoice: Invoice, side: Side) {
  const payout = invoice.payouts.findLast(isLive) ?? invoice.payouts.at(-1)
  return {
    id: invoice.id,
    label: invoice.label,
    name: side === 'company' ? invoice.contractorName : invoice.companyName,
    title: invoice.title,
    issuedAt: invoice.issuedAt.toISO()!,
    subtotal: invoice.subtotal,
    total: invoice.total,
    currency: invoice.currency,
    status: invoice.status as InvoiceStatus,
    paidHow: invoice.paidHow,
    creditsLabel: invoice.isCreditNote ? invoice.credits.label : null,
    test: invoice.test,
    held: invoice.heldAt !== null,
    /** Only the contractor is told how their money is doing. */
    payout: side === 'contractor' && payout ? payoutText(payout.status, payout.problem) : null,
  }
}

/** The invoice as it is printed, and what has happened to it since. */
export function invoiceDetail(invoice: Invoice, side: Side) {
  return {
    ...invoiceRow(invoice, side),
    company: { name: invoice.companyName, details: invoice.companyDetails },
    contractor: { name: invoice.contractorName, details: invoice.contractorDetails },
    fee: invoice.fee,
    lines: invoice.lines.map(({ id, description, minutes, rate, amount }) => ({
      id,
      description,
      minutes,
      rate,
      amount,
    })),
    paidAt: invoice.paidAt?.toISO() ?? null,
    creditReason: invoice.creditReason,
    /** The document on the other end: the invoice, or its credit note. */
    credits: reference(invoice.credits),
    creditNote: reference(invoice.creditNote),
    paymentUnderWay: invoice.payments.some(({ status }) => status === 'processing'),
    lastPaymentFailed: invoice.status === 'open' && invoice.payments.at(-1)?.status === 'failed',
  }
}

function reference(invoice: Invoice | null | undefined) {
  return invoice ? { id: invoice.id, label: invoice.label } : null
}

/** What the next invoice would say. */
export function draftRow({ engagement, weeks, subtotal, fee, total }: Draft, side: Side) {
  return {
    engagementId: engagement.id,
    title: engagement.title,
    name: side === 'company' ? engagement.application.candidateName : engagement.company.name,
    currency: engagement.currency,
    weeks,
    subtotal,
    fee,
    total,
  }
}
