import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import IdentityVerification from '#models/identity_verification'
import Invoice from '#models/invoice'
import InvoicePayment from '#models/invoice_payment'
import Payout from '#models/payout'
import User from '#models/user'
import type Company from '#models/company'
import { addDays, localTime, mondayOf } from '#domain/weeks'
import { startEngagement } from '#services/engagement_service'
import MockIdentity from '#services/identity/mock'
import { swapIdentityProvider } from '#services/identity/registry'
import { drafts, issueInvoice } from '#services/invoice_service'
import { checkLedger } from '#services/payments/ledger'
import MockPayments, { type MockAction } from '#services/payments/mock'
import { receivePaymentWebhook } from '#services/payments/events'
import { startPayment } from '#services/payments/payment_service'
import { setUpAccount } from '#services/payments/payout_accounts'
import { swapPaymentProvider, swapPlatformFee } from '#services/payments/registry'
import {
  approveSheet,
  findSheetForCompany,
  saveCorrection,
  saveWeek,
} from '#services/timesheet_service'
import { createApplication, createCompany, createJob, drainJobs, wholeTeam } from '#tests/helpers'

export const LAST_WEEK = addDays(mondayOf(localTime('UTC').day), -7)

/** The mock provider until the test is over, and nothing but the mock. */
export function useMockPayments(fee = 0) {
  const mock = new MockPayments({ secret: 'mock-secret' })
  const undo = [
    swapIdentityProvider(new MockIdentity({ secret: 'identity-secret' })),
    swapPaymentProvider(mock),
    swapPlatformFee(fee),
  ]
  return { mock, restore: () => undo.forEach((one) => one()) }
}

/** Somebody who works for a company at 42.50 an hour. */
export async function hired(setup: { company?: Company; owner?: User; contractor?: User } = {}) {
  const made = setup.company ? null : await createCompany()
  const company = setup.company ?? made!.company
  const owner = setup.owner ?? made!.owner
  const application = await createApplication(await createJob(company), setup.contractor, 'hired')
  const contractor = await User.findOrFail(application.candidateId!)
  const engagement = await startEngagement(application, owner, {
    title: 'Writer',
    currency: 'EUR',
    rate: 4250,
    weeklyLimitMinutes: 2400,
    startsOn: addDays(LAST_WEEK, -70),
    endsOn: null,
  })
  return { company, owner, contractor, engagement }
}
export type Hired = Awaited<ReturnType<typeof hired>>

const typed = (monday: string, times: string[]) =>
  times.map((time, index) => ({ day: addDays(monday, index), time, note: '' }))

/** An approved week, `back` weeks before the last one. */
export async function approvedWeek(
  { company, owner, contractor, engagement }: Hired,
  times: string[] = ['8', '8'],
  back = 0
) {
  const monday = addDays(LAST_WEEK, -7 * back)
  const sheet = await saveWeek(engagement.id, contractor, monday, typed(monday, times), true)
  const found = await findSheetForCompany(wholeTeam(company), sheet.id)
  return approveSheet(found, owner, { version: found.version, acceptOverLimit: true })
}

/** Puts an approved week right, to these times. */
export async function correctedWeek(
  { company, owner, contractor, engagement }: Hired,
  times: string[],
  back = 0
) {
  const monday = addDays(LAST_WEEK, -7 * back)
  const days = typed(monday, times)
  const sheet = await saveCorrection(engagement.id, contractor, monday, days, 'Miscounted', true)
  const found = await findSheetForCompany(wholeTeam(company), sheet.id)
  return approveSheet(found, owner, { version: found.version, acceptOverLimit: true })
}

export async function invoiceFor(set: Hired, actor = set.owner): Promise<Invoice> {
  const [draft] = await drafts({ companyId: set.company.id })
  return issueInvoice(set.engagement.id, actor, draft?.weeks ?? [])
}

/** One week of 16 hours, €680.00, on an invoice. */
export async function invoiced(setup?: Parameters<typeof hired>[0]) {
  const set = await hired(setup)
  await approvedWeek(set)
  return { ...set, invoice: await invoiceFor(set) }
}

export async function verify(user: User) {
  return IdentityVerification.create({
    userId: user.id,
    provider: 'mock',
    reference: randomUUID(),
    status: 'verified',
    nameMatch: 'matches',
    verifiedAt: DateTime.now(),
  })
}

/** Everything a payout needs. */
export async function payable(user: User, mock: MockPayments) {
  await verify(user)
  const url = await setUpAccount(user, 'DE', mock)
  await press(mock, url, 'finish')
}

/** Runs the jobs that wait, and those that they add. */
export function settle() {
  return drainJobs(DateTime.now().plus({ seconds: 20 }))
}

/** Presses a button on one of the mock's pages, and lets the worker do the rest. */
export async function press(mock: MockPayments, url: string, action: MockAction) {
  const event = await mock.act(url.split('/').at(-1)!, action)
  await receivePaymentWebhook(mock, event.body, event.headers)
  await settle()
  return event
}

/** The page to pay an invoice on. */
export async function checkoutOf(invoice: Invoice, owner: User) {
  const url = await startPayment(invoice.id, owner)
  return url!
}

export const freshInvoice = (invoice: Invoice) => Invoice.findOrFail(invoice.id)
export const paymentsOf = (invoice: Invoice) =>
  InvoicePayment.query().where('invoice_id', invoice.id).orderBy('id').preload('reversals')
export const payoutsOf = (invoice: Invoice) =>
  Payout.query().where('invoice_id', invoice.id).orderBy('id')

/** What the ledger says about one invoice, by account. */
export async function ledgerOf(invoice: Invoice): Promise<Record<string, number>> {
  const rows = await db
    .from('ledger_entries as e')
    .join('ledger_transactions as t', 't.id', 'e.transaction_id')
    .where('t.invoice_id', invoice.id)
    .groupBy('e.account')
    .havingRaw('sum(e.amount) <> 0')
    .select('e.account')
    .sum('e.amount as amount')
  return Object.fromEntries(rows.map((row) => [row.account, Number(row.amount)]))
}

/** The ledger adds up, also by the rules the database checks at a commit. */
export async function ledgerProblems() {
  await db.rawQuery('SET CONSTRAINTS ALL IMMEDIATE')
  await db.rawQuery('SET CONSTRAINTS ALL DEFERRED')
  const { problems } = await checkLedger()
  return problems
}

/** One value of something that still has to be read: `await its(freshInvoice(invoice), 'status')`. */
export async function its<Row, Key extends keyof Row>(row: Promise<Row>, key: Key) {
  const { [key]: value } = await row
  return value
}

export async function plain(row: Promise<Invoice | Payout>) {
  const found = await row
  return found.serialize()
}
