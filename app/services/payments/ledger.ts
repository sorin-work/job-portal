import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import Invoice from '#models/invoice'
import {
  LEDGER_ACCOUNT_KEYS,
  assertBalanced,
  change,
  credited,
  issued,
  opposite,
  paidOut,
  paidOutside,
  received,
  receivedUnmatched,
  reversed,
  type LedgerAccount,
  type Postings,
} from '#domain/ledger'

/**
 * Writes into the ledger and checks it. Rows are only ever added; what was
 * wrong is put right by another transaction.
 */

export type LedgerKind =
  | 'issue'
  | 'credit'
  | 'received'
  | 'reversal'
  | 'outside'
  | 'outside_undone'
  | 'payout'
  | 'payout_reversed'

type Entry = {
  kind: LedgerKind
  /** Makes the key together with the kind: the same thing is written once. */
  of: string | number
  invoice: Pick<Invoice, 'id' | 'test' | 'currency'>
  /** Other than the invoice's when somebody paid in another one. */
  currency?: string
  postings: Postings
}

/** Part of whatever changes the records it is about, so the two never differ. */
export async function post(trx: TransactionClientContract, entry: Entry) {
  const { kind, of, invoice, postings } = entry
  if (!Object.keys(postings).length) return
  assertBalanced(postings)
  const { rows } = await trx.rawQuery(
    `INSERT INTO ledger_transactions (key, kind, test, currency, invoice_id, created_at)
     VALUES (?, ?, ?, ?, ?, now()) ON CONFLICT (key) DO NOTHING RETURNING id`,
    [`${kind}:${of}`, kind, invoice.test, entry.currency ?? invoice.currency, invoice.id]
  )
  if (!rows.length) return
  await trx.table('ledger_entries').multiInsert(
    Object.entries(postings).map(([account, amount]) => ({
      transaction_id: rows[0].id,
      account,
      amount,
    }))
  )
}

export type Balance = { currency: string; test: boolean; accounts: Record<LedgerAccount, number> }

/** What stands on each account, per currency, real money first. */
export async function balances(): Promise<Balance[]> {
  const rows = await db
    .from('ledger_entries as e')
    .join('ledger_transactions as t', 't.id', 'e.transaction_id')
    .groupBy('t.currency', 't.test', 'e.account')
    .orderBy([
      { column: 't.test', order: 'asc' },
      { column: 't.currency', order: 'asc' },
    ])
    .select('t.currency', 't.test', 'e.account')
    .sum('e.amount as amount')
  const result: Balance[] = []
  for (const row of rows) {
    let balance = result.find(
      ({ currency, test }) => currency === row.currency && test === row.test
    )
    if (!balance) {
      const accounts = Object.fromEntries(LEDGER_ACCOUNT_KEYS.map((key) => [key, 0]))
      balance = {
        currency: row.currency,
        test: row.test,
        accounts: accounts as Balance['accounts'],
      }
      result.push(balance)
    }
    balance.accounts[row.account as LedgerAccount] = Number(row.amount)
  }
  return result
}

const AT_ONCE = 500

/**
 * Whether the ledger adds up: every transaction to zero, and for every invoice
 * to what the invoices, payments and payouts say. The second finds what
 * the database cannot refuse, a posting that is missing or on the wrong
 * account. Reads one snapshot, so a payment in the middle of it is no mistake.
 */
export async function checkLedger(): Promise<{ transactions: number; problems: string[] }> {
  const client = db.connection()
  const check = async (trx: QueryClientContract) => {
    const problems: string[] = []
    const crooked = await trx
      .from('ledger_transactions as t')
      .leftJoin('ledger_entries as e', 'e.transaction_id', 't.id')
      .groupBy('t.id', 't.key')
      .havingRaw('coalesce(sum(e.amount), 0) <> 0 OR count(e.id) < 2')
      .select('t.key')
    problems.push(...crooked.map((row) => `The transaction ${row.key} does not add up to zero.`))

    for (let after = 0; ;) {
      const invoices = await Invoice.query({ client: trx })
        .where('id', '>', after)
        .orderBy('id', 'asc')
        .limit(AT_ONCE)
        .preload('payments', (q) => q.preload('reversals'))
        .preload('payouts')
      if (!invoices.length) break
      after = invoices.at(-1)!.id
      const written = await writtenFor(
        invoices.map(({ id }) => id),
        trx
      )
      for (const invoice of invoices) {
        const expected = expectedFor(invoice)
        const found = written.get(invoice.id) ?? new Map<string, Postings>()
        for (const currency of new Set([...expected.keys(), ...found.keys()])) {
          const missing = change(found.get(currency) ?? {}, expected.get(currency) ?? {})
          if (Object.keys(missing).length) {
            problems.push(
              `Invoice ${invoice.label} and the ledger differ in ${currency}: ${JSON.stringify(missing)}.`
            )
          }
        }
      }
    }
    const [{ total }] = await trx.from('ledger_transactions').count('* as total')
    return { transactions: Number(total), problems }
  }
  return client.isTransaction
    ? check(client)
    : client.transaction(check, { isolationLevel: 'repeatable read' })
}

/** What the ledger has to say about an invoice, by what the records say. */
function expectedFor(invoice: Invoice): Map<string, Postings> {
  const all = new Map<string, Postings>()
  const add = (postings: Postings, currency = invoice.currency) =>
    all.set(currency, change(opposite(postings), all.get(currency) ?? {}))

  // A credit note is a transaction of the invoice it takes back.
  if (invoice.isCreditNote) return all
  add(issued(invoice.shares))
  if (invoice.status === 'credited') add(credited(invoice.shares))
  if (invoice.paidHow === 'outside') add(paidOutside(invoice.shares))
  for (const payment of invoice.payments) {
    if (payment.status !== 'paid') continue
    const { received: amount, receivedCurrency, matched } = payment
    add(matched ? received(amount!) : receivedUnmatched(amount!), receivedCurrency!)
    for (const { state, amount: back } of payment.reversals) {
      add(reversed(state, back, matched!), receivedCurrency!)
    }
  }
  for (const payout of invoice.payouts) {
    if (payout.sentAt) add(paidOut(payout.amount - payout.reversed), payout.currency)
  }
  return all
}

async function writtenFor(ids: number[], trx: QueryClientContract) {
  const rows = await trx
    .from('ledger_entries as e')
    .join('ledger_transactions as t', 't.id', 'e.transaction_id')
    .whereIn('t.invoice_id', ids)
    .groupBy('t.invoice_id', 't.currency', 'e.account')
    .select('t.invoice_id', 't.currency', 'e.account')
    .sum('e.amount as amount')
  const written = new Map<number, Map<string, Postings>>()
  for (const row of rows) {
    const invoice = written.get(row.invoice_id) ?? new Map<string, Postings>()
    written.set(row.invoice_id, invoice)
    const postings = invoice.get(row.currency) ?? {}
    invoice.set(row.currency, postings)
    postings[row.account as LedgerAccount] = Number(row.amount)
  }
  return written
}
