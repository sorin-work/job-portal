import { formatWeek } from './weeks.js'
import { byRate, lineAmount } from './hourly_pay.js'
import { percentText, shareOf } from './money.js'

/** Invoices for approved weeks, and where the money for them is. */

export const BILLING_DETAILS_MAX = 500
export const CREDIT_REASON_MAX = 300

/** Printed on every invoice and credit note. */
export const TAX_NOTE =
  'This site does not work out any tax. The amounts are those agreed on; whether tax is due on them, and who has to declare it, is for the two parties to settle.'

export type InvoiceStatus = 'open' | 'paid' | 'credited'

export const INVOICE_LABELS: Record<InvoiceStatus, string> = {
  open: 'Not paid',
  paid: 'Paid',
  credited: 'Credited',
}

/** "C12-0007". The number of the company keeps the series of two companies apart. */
export function invoiceLabel(options: { companyId: number; number: number; test: boolean }) {
  const { companyId, number, test } = options
  return `${test ? 'TEST-' : ''}C${companyId}-${String(number).padStart(4, '0')}`
}

/** An approved timesheet: a week, or a correction of one. */
export type ApprovedWeek = {
  id: number
  monday: string
  correction: number
  minutes: number
  amount: number
  days: Array<{ minutes: number; rate: number }>
}

export type InvoiceLine = {
  timesheetId: number | null
  description: string
  minutes: number | null
  rate: number | null
  amount: number
}

/**
 * The lines of an invoice. The sums are those that were approved, so nothing
 * is rounded here a second time. A week with a change of the rate gets a line
 * for each, so that every line can be checked with a calculator. A correction
 * is the difference to what was approved, which is no time at a rate.
 */
export function linesFor(weeks: ApprovedWeek[]): InvoiceLine[] {
  return [...weeks]
    .sort((a, b) => a.monday.localeCompare(b.monday) || a.correction - b.correction)
    .flatMap((week): InvoiceLine[] => {
      const name = formatWeek(week.monday)
      const rates = week.correction ? [] : byRate(week.days)
      const lines = rates.map(({ minutes, rate }) => ({
        timesheetId: week.id,
        description: name,
        minutes,
        rate,
        amount: lineAmount(minutes, rate),
      }))
      if (lines.length && sum(lines) === week.amount) return lines
      return [
        {
          timesheetId: week.id,
          description: week.correction ? `Correction for ${name}` : name,
          minutes: week.minutes,
          rate: null,
          amount: week.amount,
        },
      ]
    })
}

/** The fee is a line of its own on top, so the contractor gets what was approved. */
export function withFee(lines: InvoiceLine[], basisPoints: number) {
  const subtotal = sum(lines)
  const fee = shareOf(subtotal, basisPoints)
  const all = fee
    ? [
        ...lines,
        {
          timesheetId: null,
          description: `Fee of this site, ${percentText(basisPoints)}`,
          minutes: null,
          rate: null,
          amount: fee,
        },
      ]
    : lines
  return { lines: all, subtotal, fee, total: subtotal + fee }
}

function sum(lines: InvoiceLine[]) {
  return lines.reduce((total, { amount }) => total + amount, 0)
}

/* ---------------------------------------------------------------- money in */

export type PaymentStatus = 'starting' | 'open' | 'processing' | 'paid' | 'failed' | 'expired'

export const UNDER_WAY: readonly PaymentStatus[] = ['starting', 'open', 'processing']

/** Paid is for good, whatever comes late; what is over does not start again. */
export function nextPaymentStatus(current: PaymentStatus, incoming: PaymentStatus): PaymentStatus {
  if (current === 'paid' || incoming === 'paid') return 'paid'
  if (!UNDER_WAY.includes(current)) return current
  if (current === 'processing' && UNDER_WAY.includes(incoming)) return current
  return incoming
}

/** One payment that has arrived and what was taken back of it. */
export type Received = {
  matched: boolean
  amount: number
  reversals: Array<{ state: 'none' | 'held' | 'gone'; amount: number; undecided: boolean }>
}

/**
 * Where the money for an invoice stands.
 * `complete`: exactly the total is here and nothing is disputed.
 * `gone`: nothing is here, because it went back or never came.
 * `unclear`: anything else, which only a person can sort out.
 */
export function moneyState(total: number, payments: Received[]): 'complete' | 'gone' | 'unclear' {
  const reversals = payments.flatMap((payment) => payment.reversals)
  if (reversals.some((one) => one.undecided || one.state === 'held')) return 'unclear'
  const left = (rows: Received[]) =>
    rows.reduce(
      (all, { amount, reversals: back }) =>
        all +
        amount -
        back.reduce((taken, one) => taken + (one.state === 'gone' ? one.amount : 0), 0),
      0
    )
  // Money that belongs to no invoice has to go back first.
  if (left(payments.filter(({ matched }) => !matched)) !== 0) return 'unclear'
  const here = left(payments.filter(({ matched }) => matched))
  return here === total ? 'complete' : here === 0 ? 'gone' : 'unclear'
}

/* --------------------------------------------------------------- money out */

export type PayoutStatus =
  'waiting' | 'sending' | 'sent' | 'failed' | 'review' | 'reversed' | 'cancelled'

/** Why a payout waits. */
export type PayoutProblem = 'identity' | 'account' | 'hold' | 'gone'

/** What the contractor reads about the money for one invoice. */
export function payoutText(status: PayoutStatus, problem: PayoutProblem | null): string {
  if (status === 'sent') return 'Sent to your payout account'
  if (status === 'reversed') return 'Taken back from your payout account'
  if (status === 'cancelled') return 'The payment went back to the company'
  if (status === 'waiting' && problem === 'identity') return 'Waits for your identity check'
  if (status === 'waiting' && problem === 'account') return 'Waits for your payout account'
  if (status === 'waiting' && !problem) return 'On its way'
  if (status === 'sending') return 'On its way'
  return 'The site is looking into it'
}

export type AccountStatus = 'incomplete' | 'checking' | 'ready' | 'closed'
