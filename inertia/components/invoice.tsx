import { Link, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import { Alert, Button, Card, Field, TextArea, cx } from '~/components/ui'
import Pagination from '~/components/pagination'
import { formatMinutes, formatMoney, formatRate } from '@domain/hourly_pay'
import {
  BILLING_DETAILS_MAX,
  INVOICE_LABELS,
  TAX_NOTE,
  type InvoiceStatus,
} from '@domain/invoices'

export type DraftRow = {
  engagementId: number
  title: string
  name: string
  currency: string
  weeks: number[]
  subtotal: number
  fee: number
  total: number
}

export type InvoiceRow = {
  id: number
  label: string
  name: string
  title: string
  issuedAt: string
  subtotal: number
  total: number
  currency: string
  status: InvoiceStatus
  paidHow: 'provider' | 'outside' | null
  creditsLabel: string | null
  test: boolean
  held: boolean
  payout: string | null
}

export type InvoiceDetail = InvoiceRow & {
  company: { name: string; details: string }
  contractor: { name: string; details: string }
  fee: number
  lines: Array<{
    id: number
    description: string
    minutes: number | null
    rate: number | null
    amount: number
  }>
  paidAt: string | null
  creditReason: string | null
  credits: { id: number; label: string } | null
  creditNote: { id: number; label: string } | null
  paymentUnderWay: boolean
  lastPaymentFailed: boolean
}

type Side = 'company' | 'contractor'

const base = (side: Side) => (side === 'company' ? '/employer/work/invoices' : '/work/invoices')

const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export function InvoiceBadge({ invoice }: { invoice: InvoiceRow }) {
  const text = invoice.creditsLabel ? 'Credit note' : INVOICE_LABELS[invoice.status]
  const style =
    invoice.creditsLabel || invoice.status === 'credited'
      ? 'bg-slate-100 text-slate-700'
      : invoice.status === 'paid'
        ? 'bg-green-100 text-green-800'
        : 'bg-amber-100 text-amber-900'
  return (
    <span className={cx('rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', style)}>
      {text}
    </span>
  )
}

function TestBadge() {
  return (
    <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800">
      Test
    </span>
  )
}

/** Approved weeks that are on no invoice yet, one button per engagement. */
export function DraftList({ drafts, side }: { drafts: DraftRow[]; side: Side }) {
  if (!drafts.length) {
    return (
      <p className="text-sm text-slate-600">
        No approved week is waiting. Weeks can go on an invoice as soon as they are approved.
      </p>
    )
  }
  return (
    <ul className="divide-y divide-slate-100">
      {drafts.map((draft) => (
        <Draft key={draft.engagementId} draft={draft} side={side} />
      ))}
    </ul>
  )
}

function Draft({ draft, side }: { draft: DraftRow; side: Side }) {
  const { post, processing, transform } = useForm({})
  const money = (amount: number) => formatMoney(amount, draft.currency)
  function submit(event: FormEvent) {
    event.preventDefault()
    transform(() => ({ engagementId: draft.engagementId, weeks: draft.weeks }))
    post(base(side))
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium break-words">
          {draft.name}, {draft.title}
        </p>
        <p className="text-slate-600">
          {draft.weeks.length === 1 ? 'One entry' : `${draft.weeks.length} entries`},{' '}
          {money(draft.subtotal)}
          {draft.fee > 0 ? `, and ${money(draft.fee)} for this site` : ''}
        </p>
      </div>
      {draft.subtotal > 0 ? (
        <form onSubmit={submit}>
          <Button variant="secondary" disabled={processing}>
            Make an invoice
          </Button>
        </form>
      ) : (
        <p className="text-xs text-slate-500">
          Corrections take off more than there is. They go on the next invoice.
        </p>
      )}
    </li>
  )
}

export function InvoiceList(props: {
  invoices: InvoiceRow[]
  meta: { currentPage: number; lastPage: number }
  side: Side
}) {
  const { invoices, meta, side } = props
  if (!invoices.length) return <p className="text-sm text-slate-600">There is no invoice yet.</p>
  return (
    <>
      <ul className="divide-y divide-slate-100">
        {invoices.map((invoice) => (
          <li
            key={invoice.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm"
          >
            <div className="min-w-0">
              <Link
                href={`${base(side)}/${invoice.id}`}
                className="font-medium text-brand-700 hover:underline"
              >
                {invoice.label}
              </Link>
              <p className="break-words text-slate-600">
                {invoice.name}, {invoice.title}, {date(invoice.issuedAt)}
              </p>
              {invoice.payout ? <p className="text-slate-600">{invoice.payout}</p> : null}
            </div>
            <span className="flex items-center gap-3">
              {invoice.test ? <TestBadge /> : null}
              <InvoiceBadge invoice={invoice} />
              <span className="tabular-nums">
                {formatMoney(
                  side === 'company' ? invoice.total : invoice.subtotal,
                  invoice.currency
                )}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <Pagination {...meta} href={(page) => `${base(side)}?page=${page}`} />
    </>
  )
}

/** Address, tax number and the like, printed below the name. */
export function BillingDetails(props: { details: string; side: Side; readOnly?: boolean }) {
  const { data, setData, put, processing, errors } = useForm({ details: props.details })
  if (props.readOnly) {
    return (
      <p className="text-sm whitespace-pre-line text-slate-700">
        {props.details || 'Nothing so far. An owner of the company can enter it.'}
      </p>
    )
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        put(`${base(props.side)}/details`, { preserveScroll: true })
      }}
    >
      <Field
        label="Printed below the name"
        name="details"
        error={errors.details}
        hint={
          props.side === 'company'
            ? 'For example your address and tax number. Every contractor who gets an invoice sees it.'
            : 'For example your address and tax number. The companies you work for see it. Leave out your bank account.'
        }
      >
        <TextArea
          name="details"
          rows={4}
          maxLength={BILLING_DETAILS_MAX}
          value={data.details}
          onChange={(event) => setData('details', event.target.value)}
        />
      </Field>
      <Button variant="secondary" disabled={processing}>
        Save
      </Button>
    </form>
  )
}

/** What is wrong or still to come, above the invoice and not on paper. */
export function InvoiceNotes({ invoice, side }: { invoice: InvoiceDetail; side: Side }) {
  return (
    <div className="mb-4 space-y-3 empty:hidden print:hidden">
      {invoice.held ? (
        <Alert kind="error">
          Something about the money for this invoice is unclear, for example a refund or a dispute.
          The people who run this site know about it and are looking into it.
        </Alert>
      ) : null}
      {invoice.paymentUnderWay && invoice.status === 'open' ? (
        <Alert kind="info">
          {side === 'company'
            ? 'You have paid, and the bank has not sent the money yet. This can take some days.'
            : 'The company has paid, and the bank has not sent the money yet. This can take some days.'}
        </Alert>
      ) : null}
      {invoice.lastPaymentFailed && side === 'company' ? (
        <Alert kind="error">The last payment has failed. The invoice is still open.</Alert>
      ) : null}
    </div>
  )
}

export function InvoicePaper({ invoice, side }: { invoice: InvoiceDetail; side: Side }) {
  const money = (amount: number) => formatMoney(amount, invoice.currency)
  const link = (other: { id: number; label: string }) => (
    <Link href={`${base(side)}/${other.id}`} className="text-brand-700 underline">
      {other.label}
    </Link>
  )
  return (
    <Card className="print:border-0 print:p-0 print:shadow-none">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            {invoice.creditsLabel ? 'Credit note' : 'Invoice'} {invoice.label}
          </h1>
          <p className="text-sm text-slate-600">
            {date(invoice.issuedAt)} · {invoice.title}
          </p>
        </div>
        <span className="flex gap-2">
          {invoice.test ? <TestBadge /> : null}
          <InvoiceBadge invoice={invoice} />
        </span>
      </div>
      {invoice.test ? (
        <p className="mt-3 text-sm font-medium text-purple-800">
          This is a test and not a real invoice.
        </p>
      ) : null}
      {invoice.credits ? (
        <p className="mt-3 text-sm">
          Takes back invoice {link(invoice.credits)}. Reason: {invoice.creditReason}
        </p>
      ) : null}
      {invoice.creditNote ? (
        <p className="mt-3 text-sm">Taken back by credit note {link(invoice.creditNote)}.</p>
      ) : null}

      <div className="mt-6 grid gap-6 text-sm sm:grid-cols-2">
        <Party title="From" {...invoice.contractor} />
        <Party title="To" {...invoice.company} />
      </div>

      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-300 text-xs text-slate-500 uppercase">
            <tr>
              <th className="py-2 pr-4">For</th>
              <th className="py-2 pr-4 text-right">Hours</th>
              <th className="py-2 pr-4 text-right">Rate</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {invoice.lines.map((line) => (
              <tr key={line.id}>
                <td className="py-2 pr-4">{line.description}</td>
                <td className="py-2 pr-4 text-right">
                  {line.minutes === null ? '' : formatMinutes(line.minutes)}
                </td>
                <td className="py-2 pr-4 text-right whitespace-nowrap">
                  {line.rate === null ? '' : formatRate(line.rate, invoice.currency)}
                </td>
                <td className="py-2 text-right whitespace-nowrap">{money(line.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-300 tabular-nums">
            {invoice.fee !== 0 ? (
              <tr>
                <td className="pt-2" colSpan={3}>
                  For the contractor
                </td>
                <td className="pt-2 text-right">{money(invoice.subtotal)}</td>
              </tr>
            ) : null}
            <tr className="font-semibold">
              <td className="py-2" colSpan={3}>
                Total
              </td>
              <td className="py-2 text-right">{money(invoice.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {invoice.status === 'paid' ? (
        <p className="mt-4 text-sm">
          {invoice.paidHow === 'outside'
            ? `The company marked it as paid outside this site on ${date(invoice.paidAt!)}.`
            : `Paid through this site on ${date(invoice.paidAt!)}.`}
        </p>
      ) : null}
      <p className="mt-6 text-xs text-slate-500">{TAX_NOTE}</p>
    </Card>
  )
}

function Party({ title, name, details }: { title: string; name: string; details: string }) {
  return (
    <div>
      <p className="text-xs text-slate-500 uppercase">{title}</p>
      <p className="font-medium break-words">{name}</p>
      <p className="break-words whitespace-pre-line text-slate-700">{details}</p>
    </div>
  )
}

export function PrintButton() {
  return (
    <Button type="button" variant="secondary" onClick={() => window.print()}>
      Print or save as PDF
    </Button>
  )
}

/** A button that asks once more before it does something. */
export function Confirm(props: { label: string; question: string; onYes: () => void }) {
  const [asked, setAsked] = useState(false)
  if (!asked) {
    return (
      <Button type="button" variant="secondary" onClick={() => setAsked(true)}>
        {props.label}
      </Button>
    )
  }
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      {props.question}
      <Button
        type="button"
        onClick={() => {
          setAsked(false)
          props.onYes()
        }}
      >
        Yes
      </Button>
      <Button type="button" variant="secondary" onClick={() => setAsked(false)}>
        No
      </Button>
    </span>
  )
}
