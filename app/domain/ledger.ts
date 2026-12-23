/**
 * What the ledger writes down, as pure rules. Every event becomes one
 * transaction whose entries add up to zero: plus is what we have or are owed
 * (debit), minus is what we owe or earned (credit). docs/payments.md has a
 * table with examples.
 */

export const LEDGER_ACCOUNTS = {
  company_owes: 'Companies still have to pay',
  provider: 'At the payment provider',
  outside: 'Fees paid outside the site',
  disputed: 'Taken back by a bank while a dispute is open',
  contractor_due: 'Owed to contractors',
  platform_fee: 'Platform fees',
  unmatched: 'Received, but not what an invoice says',
} as const

export type LedgerAccount = keyof typeof LEDGER_ACCOUNTS
export const LEDGER_ACCOUNT_KEYS = Object.keys(LEDGER_ACCOUNTS) as LedgerAccount[]

/** What stands on each account after something happened. Zeros are left out. */
export type Postings = Partial<Record<LedgerAccount, number>>

type Shares = { subtotal: number; fee: number }

export function issued({ subtotal, fee }: Shares): Postings {
  return clean({ company_owes: subtotal + fee, contractor_due: -subtotal, platform_fee: -fee })
}

/** A credit note undoes the whole invoice. */
export function credited(shares: Shares): Postings {
  return opposite(issued(shares))
}

/** The provider has the company's money. */
export function received(amount: number): Postings {
  return clean({ provider: amount, company_owes: -amount })
}

/** The provider has money that does not fit the invoice, or came twice. */
export function receivedUnmatched(amount: number): Postings {
  return clean({ provider: amount, unmatched: -amount })
}

/** The company says it paid the contractor and the fee by itself. */
export function paidOutside({ subtotal, fee }: Shares): Postings {
  return clean({ company_owes: -(subtotal + fee), contractor_due: subtotal, outside: fee })
}

/** The contractor's share has left for their account at the provider. */
export function paidOut(amount: number): Postings {
  return clean({ contractor_due: amount, provider: -amount })
}

/**
 * Where the money of a refund or a dispute is:
 * `none` still or again with us, `held` taken by a bank that has not decided,
 * `gone` back with the company.
 */
export type ReversalState = 'none' | 'held' | 'gone'

/**
 * What a refund or a dispute does to the ledger in all, once it is in this
 * state. `matched` is false when the money never settled an invoice.
 */
export function reversed(state: ReversalState, amount: number, matched: boolean): Postings {
  if (state === 'none') return {}
  if (state === 'held') return clean({ provider: -amount, disputed: amount })
  return clean(
    matched ? { provider: -amount, company_owes: amount } : { provider: -amount, unmatched: amount }
  )
}

/**
 * What has to be written so that the ledger says `after` where it said
 * `before`. Empty when it says so already, which is what makes hearing of the
 * same thing twice harmless.
 */
export function change(before: Postings, after: Postings): Postings {
  const result: Postings = {}
  for (const account of LEDGER_ACCOUNT_KEYS) {
    result[account] = (after[account] ?? 0) - (before[account] ?? 0)
  }
  return clean(result)
}

export function opposite(postings: Postings): Postings {
  return change(postings, {})
}

export function sumOf(postings: Postings): number {
  return Object.values(postings).reduce((sum, amount) => sum + amount, 0)
}

/** The database refuses such a transaction too; this names the mistake earlier. */
export function assertBalanced(postings: Postings) {
  const amounts = Object.values(postings)
  if (!amounts.every((amount) => Number.isSafeInteger(amount) && amount !== 0)) {
    throw new Error('ledger: amounts are whole numbers other than zero')
  }
  if (sumOf(postings) !== 0) throw new Error('ledger: the entries do not add up')
}

function clean(postings: Postings): Postings {
  return Object.fromEntries(
    Object.entries(postings).filter(([, amount]) => amount !== 0)
  ) as Postings
}
