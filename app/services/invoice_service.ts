import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import BillingProfile from '#models/billing_profile'
import Engagement from '#models/engagement'
import Invoice from '#models/invoice'
import Payout from '#models/payout'
import Timesheet from '#models/timesheet'
import type User from '#models/user'
import { credited, issued, opposite, paidOutside } from '#domain/ledger'
import {
  invoiceLabel,
  linesFor,
  withFee,
  type InvoiceLine,
  type ApprovedWeek,
} from '#domain/invoices'
import { WorkRefused, refuseOwn } from '#services/engagement_service'
import { post } from '#services/payments/ledger'
import { closePayment, lockInvoice } from '#services/payments/payment_service'
import { paymentProvider, platformFee } from '#services/payments/registry'
import { tellAbout } from '#services/payments/tell'

/**
 * Invoices for approved weeks. Once issued one is never changed: what was
 * wrong is taken back with a credit note, and the weeks go on a new invoice.
 */

const CHANGED = 'This has changed since you opened the page. Please look at it again.'

/** Invoices belong to the kind of money the site is set up for right now. */
const testNow = () => paymentProvider()?.test ?? false

/* ---------------------------------------------------------------- loading */

/** Approved weeks and corrections that are on no invoice yet. */
export function openWeeks(trx?: TransactionClientContract) {
  return Timesheet.query(trx ? { client: trx } : undefined)
    .withScopes((scopes) => scopes.approved())
    .whereNotExists((q) =>
      q
        .from('invoiced_weeks')
        .whereColumn('invoiced_weeks.timesheet_id', 'timesheets.id')
        .where('invoiced_weeks.test', testNow())
    )
    .preload('days')
    .orderBy('week_starts_on', 'asc')
    .orderBy('correction', 'asc')
}

export function weekOf(sheet: Timesheet): ApprovedWeek {
  return {
    id: sheet.id,
    monday: sheet.weekStartsOn,
    correction: sheet.correction,
    minutes: sheet.minutes,
    amount: sheet.amount!,
    days: sheet.days.map(({ minutes, rate }) => ({ minutes, rate: rate! })),
  }
}

export type Draft = {
  engagement: Engagement
  weeks: number[]
  total: number
  subtotal: number
  fee: number
  lines: InvoiceLine[]
}

/** What the next invoice of each engagement would say. */
export async function drafts(
  whose: { companyId: number } | { contractorId: number }
): Promise<Draft[]> {
  const sheets = await openWeeks()
    .whereHas('engagement', (q) => {
      if ('companyId' in whose) q.where('company_id', whose.companyId)
      else q.where('contractor_id', whose.contractorId)
      q.whereNotNull('contractor_id')
    })
    .preload('engagement', (q) => q.preload('company').preload('application'))
  const byEngagement = new Map<number, Timesheet[]>()
  for (const sheet of sheets) {
    byEngagement.set(sheet.engagementId, [...(byEngagement.get(sheet.engagementId) ?? []), sheet])
  }
  return [...byEngagement.values()].map((all) => ({
    engagement: all[0].engagement,
    weeks: all.map(({ id }) => id),
    ...withFee(linesFor(all.map(weekOf)), platformFee()),
  }))
}

function complete() {
  return Invoice.query()
    .preload('lines')
    .preload('credits')
    .preload('creditNote')
    .preload('company')
    .preload('payouts')
    .preload('payments', (q) => q.preload('reversals'))
}

/** 404 for one of somebody else. */
export function findInvoice(
  whose: { companyId: number } | { contractorId: number },
  id: unknown
): Promise<Invoice> {
  const query = complete().where('id', Number(id) || 0)
  if ('companyId' in whose) query.where('company_id', whose.companyId)
  else query.where('contractor_id', whose.contractorId)
  return query.firstOrFail()
}

export function listInvoices(
  whose: { companyId: number } | { contractorId: number },
  page: number,
  perPage = 25
) {
  const query = Invoice.query()
    .preload('company')
    .preload('credits')
    .preload('payouts')
    .orderBy('id', 'desc')
  if ('companyId' in whose) query.where('company_id', whose.companyId)
  else query.where('contractor_id', whose.contractorId)
  return query.paginate(page, perPage)
}

/* --------------------------------------------------------- billing details */

type Party = { userId: number } | { companyId: number }

const partyColumn = (party: Party) =>
  'userId' in party ? { user_id: party.userId } : { company_id: party.companyId }

export async function billingDetails(party: Party, trx?: TransactionClientContract) {
  const row = await BillingProfile.query(trx ? { client: trx } : undefined)
    .where(partyColumn(party))
    .first()
  return row?.details ?? ''
}

/** For the next invoices; those that are issued keep what they say. */
export async function saveBillingDetails(party: Party, details: string | null) {
  if (!details) {
    await BillingProfile.query().where(partyColumn(party)).delete()
    return
  }
  await BillingProfile.updateOrCreate(party, { details })
}

/* ---------------------------------------------------------------- issuing */

/**
 * Issues an invoice for all approved weeks that are on none. `seen` are the
 * weeks somebody had in front of them when they clicked.
 */
export async function issueInvoice(
  engagementId: number,
  actor: User,
  seen: number[]
): Promise<Invoice> {
  return db.transaction(async (trx) => {
    const engagement = await lockEngagement(engagementId, trx)
    if (engagement.contractorId === null) {
      throw new WorkRefused('The contractor has deleted their account.')
    }
    const sheets = await openWeeks(trx).where('engagement_id', engagement.id)
    const ids = new Set(seen)
    if (sheets.length !== ids.size || !sheets.every(({ id }) => ids.has(id))) {
      throw new WorkRefused(CHANGED)
    }
    const invoice = await writeInvoice(engagement, sheets, actor, trx)
    await tellAbout(invoice, 'issued', trx)
    return invoice
  })
}

/**
 * Writes an invoice for these weeks. The engagement has to be locked, and to
 * come with its company and contractor.
 */
export async function writeInvoice(
  engagement: Engagement,
  sheets: Timesheet[],
  actor: User,
  trx: TransactionClientContract
) {
  const draft = withFee(linesFor(sheets.map(weekOf)), platformFee())
  if (draft.subtotal <= 0) {
    throw new WorkRefused(
      'The corrections take off as much as the weeks are worth. They go on the invoice for the next approved week.'
    )
  }

  const { contractor, company } = engagement
  const invoice = await insert(
    {
      companyId: company.id,
      engagementId: engagement.id,
      contractorId: contractor.id,
      issuedById: actor.id,
      companyName: company.name,
      companyDetails: await billingDetails({ companyId: company.id }, trx),
      contractorName: contractor.fullName,
      contractorDetails: await billingDetails({ userId: contractor.id }, trx),
      title: engagement.title,
      currency: engagement.currency,
      subtotal: draft.subtotal,
      fee: draft.fee,
      total: draft.total,
      feeBasisPoints: platformFee(),
      test: testNow(),
      status: 'open',
    },
    draft.lines,
    trx
  )
  // The key of this table refuses a week that is on another invoice.
  await trx
    .table('invoiced_weeks')
    .multiInsert(
      sheets.map(({ id }) => ({ timesheet_id: id, test: invoice.test, invoice_id: invoice.id }))
    )
  await post(trx, {
    kind: 'issue',
    of: invoice.id,
    invoice,
    postings: issued(invoice.shares),
  })
  return invoice
}

/**
 * The locks of changeEngagement, after one on the contractor: the invoice will
 * point to them, and the deletion of an account locks the person first.
 */
async function lockEngagement(id: number, trx: TransactionClientContract) {
  await trx.rawQuery(
    'SELECT 1 FROM users WHERE id = (SELECT contractor_id FROM engagements WHERE id = ?) FOR KEY SHARE',
    [id]
  )
  await trx.rawQuery(
    'SELECT 1 FROM applications WHERE id = (SELECT application_id FROM engagements WHERE id = ?) FOR UPDATE',
    [id]
  )
  return Engagement.query({ client: trx })
    .where('id', id)
    .preload('company')
    .preload('contractor')
    .forUpdate()
    .firstOrFail()
}

/** Gives the next number of the company. A number is never skipped and never used twice. */
async function insert(
  data: Partial<Invoice> & { companyId: number; test: boolean },
  lines: InvoiceLine[],
  trx: TransactionClientContract
) {
  const { companyId, test } = data
  const { rows } = await trx.rawQuery(
    `INSERT INTO invoice_counters (company_id, test, last_number) VALUES (?, ?, 1)
     ON CONFLICT (company_id, test) DO UPDATE SET last_number = invoice_counters.last_number + 1
     RETURNING last_number`,
    [companyId, test]
  )
  const number: number = rows[0].last_number
  const invoice = await Invoice.create(
    { ...data, number, label: invoiceLabel({ companyId, number, test }), issuedAt: DateTime.now() },
    { client: trx }
  )
  await trx.table('invoice_lines').multiInsert(
    lines.map((line, index) => ({
      invoice_id: invoice.id,
      position: index + 1,
      timesheet_id: line.timesheetId,
      description: line.description,
      minutes: line.minutes,
      rate: line.rate,
      amount: line.amount,
    }))
  )
  return invoice
}

/* --------------------------------------------------- settling and taking back */

/** Locks an invoice that nobody can pay at the provider any more, and that is still open. */
async function settle<Result>(
  invoice: Invoice,
  actor: User,
  work: (invoice: Invoice, trx: TransactionClientContract) => Promise<Result>
) {
  refuseOwn(await Engagement.findOrFail(invoice.engagementId), actor)
  if (invoice.isCreditNote || invoice.status !== 'open') throw new WorkRefused(CHANGED)
  await closePayment(invoice.id)
  return db.transaction(async (trx) => {
    const now = await lockInvoice(invoice.id, trx)
    if (now.status !== 'open') throw new WorkRefused(CHANGED)
    if (now.heldAt) {
      throw new WorkRefused(
        'Something about the money for this invoice is unclear. The people who run this site are looking into it.'
      )
    }
    const underWay = await trx
      .from('invoice_payments')
      .where('invoice_id', now.id)
      .whereIn('status', ['starting', 'open', 'processing'])
      .first()
    if (underWay) throw new WorkRefused('Somebody has just started to pay this invoice.')
    return work(now, trx)
  })
}

/** Takes the whole invoice back. Its weeks can go on a new one. */
export async function creditInvoice(invoice: Invoice, actor: User, reason: string) {
  await invoice.load('lines')
  return settle(invoice, actor, async (now, trx) => {
    const negative = (amount: number) => (amount === 0 ? 0 : -amount)
    const note = await insert(
      {
        companyId: now.companyId,
        engagementId: now.engagementId,
        contractorId: now.contractorId,
        issuedById: actor.id,
        creditsId: now.id,
        creditReason: reason,
        companyName: now.companyName,
        companyDetails: now.companyDetails,
        contractorName: now.contractorName,
        contractorDetails: now.contractorDetails,
        title: now.title,
        currency: now.currency,
        subtotal: negative(now.subtotal),
        fee: negative(now.fee),
        total: negative(now.total),
        feeBasisPoints: now.feeBasisPoints,
        test: now.test,
        status: 'credited',
      },
      invoice.lines.map((line) => ({
        timesheetId: line.timesheetId,
        description: line.description,
        minutes: line.minutes === null ? null : negative(line.minutes),
        rate: line.rate,
        amount: negative(line.amount),
      })),
      trx
    )
    await now.merge({ status: 'credited' }).save()
    await Payout.query({ client: trx })
      .where('invoice_id', now.id)
      .whereIn('status', ['waiting', 'failed'])
      .update({ status: 'cancelled', problem: null })
    await trx.from('invoiced_weeks').where('invoice_id', now.id).delete()
    await post(trx, { kind: 'credit', of: now.id, invoice: now, postings: credited(now.shares) })
    await tellAbout(note, 'credited', trx)
    return note
  })
}

/** The company says that it paid by itself. The site believes it and tells the contractor. */
export async function markPaidOutside(invoice: Invoice, actor: User) {
  await settle(invoice, actor, async (now, trx) => {
    await now.merge({ status: 'paid', paidAt: DateTime.now(), paidHow: 'outside' }).save()
    await post(trx, {
      kind: 'outside',
      of: `${now.id}:${await timesOutside(now, trx)}`,
      invoice: now,
      postings: paidOutside(now.shares),
    })
    await tellAbout(now, 'paid_outside', trx)
  })
}

/** For a click by mistake, as long as the mark is all there is. */
export async function undoPaidOutside(invoice: Invoice, actor: User) {
  refuseOwn(await Engagement.findOrFail(invoice.engagementId), actor)
  await db.transaction(async (trx) => {
    const now = await lockInvoice(invoice.id, trx)
    if (now.status !== 'paid' || now.paidHow !== 'outside') throw new WorkRefused(CHANGED)
    const times = await timesOutside(now, trx)
    await now.merge({ status: 'open', paidAt: null, paidHow: null }).save()
    await post(trx, {
      kind: 'outside_undone',
      of: `${now.id}:${times - 1}`,
      invoice: now,
      postings: opposite(paidOutside(now.shares)),
    })
    await tellAbout(now, 'paid_outside_undone', trx)
  })
}

async function timesOutside(invoice: Invoice, trx: TransactionClientContract) {
  const [{ total }] = await trx
    .from('ledger_transactions')
    .where({ invoice_id: invoice.id, kind: 'outside' })
    .count('* as total')
  return Number(total)
}
