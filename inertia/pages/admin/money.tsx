import { router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import { Alert, Button, Card } from '~/components/ui'
import { formatMoney } from '@domain/hourly_pay'
import type { PayoutStatus } from '@domain/invoices'
import { percentText } from '@domain/money'

type Props = {
  provider: { label: string; test: boolean } | null
  fee: number
  names: Array<{ key: string; name: string }>
  balances: Array<{ currency: string; test: boolean; accounts: Record<string, number> }>
  check: { transactions: number; problems: string[] }
  troubled: Array<{
    id: number
    label: string
    currency: string
    total: number
    test: boolean
    held: boolean
    problem: string | null
    payments: Array<{
      id: string | null
      amount: number
      currency: string
      matched: boolean
      reversals: Array<{
        id: number
        kind: 'refund' | 'dispute'
        state: 'none' | 'held' | 'gone'
        amount: number
        undecided: boolean
      }>
    }>
    payout?: {
      id: number
      status: PayoutStatus
      amount: number
      reversed: number
      transfer: string | null
    }
  }>
}

const PAYOUTS: Record<PayoutStatus, string> = {
  waiting: 'not sent',
  sending: 'asked for, no answer yet',
  sent: 'sent',
  failed: 'refused by the provider, nothing was sent',
  review: 'not what we asked for',
  reversed: 'taken back',
  cancelled: 'not needed any more',
}
const STATES = {
  none: 'the money is with us',
  held: 'the bank holds the money',
  gone: 'the money is back with the company',
}

export default function AdminMoney(props: Props) {
  const { provider, balances, names, check, troubled } = props
  return (
    <AppLayout title="Money" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      <p className="mb-4 text-sm text-slate-600">
        {provider
          ? `Companies pay contractors with ${provider.label}${provider.test ? ', as a test without real money' : ''}.`
          : 'Companies pay contractors outside this site; no payment provider is set up.'}{' '}
        The fee of this site is {percentText(props.fee)}.
      </p>
      <div className="mb-8">
        {check.problems.length ? (
          <Alert kind="error">
            <p className="font-medium">The ledger does not add up.</p>
            <ul className="mt-1 list-disc pl-5">
              {check.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </Alert>
        ) : (
          <Alert kind="success">
            The ledger adds up: {check.transactions}{' '}
            {check.transactions === 1 ? 'transaction' : 'transactions'}, checked just now.
          </Alert>
        )}
      </div>

      <h2 className="mb-3 text-lg font-semibold">Needs somebody to look</h2>
      {troubled.length ? (
        <ul className="mb-8 space-y-4">
          {troubled.map((invoice) => (
            <li key={invoice.id}>
              <Trouble invoice={invoice} />
            </li>
          ))}
        </ul>
      ) : (
        <Card className="mb-8">
          <p className="text-sm text-slate-600">
            Nothing. Refunds, disputes, wrong sums and refused payouts would be here.
          </p>
        </Card>
      )}

      <h2 className="mb-3 text-lg font-semibold">What stands where</h2>
      {balances.length ? (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Account</th>
                {balances.map(({ currency, test }) => (
                  <th key={`${currency}${test}`} className="px-4 py-3 text-right">
                    {currency}
                    {test ? ' (test)' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {names.map(({ key, name }) => (
                <tr key={key}>
                  <td className="px-4 py-2">{name}</td>
                  {balances.map(({ currency, test, accounts }) => (
                    <td key={`${currency}${test}`} className="px-4 py-2 text-right">
                      {formatMoney(accounts[key], currency)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            Above zero is what is there or owed to this site, below zero what it owes or has earned.
            Each column adds up to zero. What the provider charges is not in here.
          </p>
        </Card>
      ) : (
        <p className="text-sm text-slate-600">There is no invoice yet.</p>
      )}
    </AppLayout>
  )
}

function Trouble({ invoice }: { invoice: Props['troubled'][number] }) {
  const { payout } = invoice
  return (
    <Card className="space-y-3 text-sm">
      <p className="font-medium">
        {invoice.label}, {formatMoney(invoice.total, invoice.currency)}
        {invoice.test ? ' (test)' : ''}
      </p>
      <ul className="list-disc space-y-1 pl-5 text-slate-700">
        {invoice.payments.map((payment, index) => (
          <li key={payment.id ?? index}>
            Received {formatMoney(payment.amount, payment.currency)}
            {payment.matched ? '' : ', which does not settle the invoice'}
            {payment.id ? <Number id={payment.id} /> : null}
            {payment.reversals.map((one) => (
              <span key={one.id} className="block">
                {one.kind === 'refund' ? 'Refund' : 'Dispute'} over{' '}
                {formatMoney(one.amount, payment.currency)}: {STATES[one.state]}
                {one.undecided ? ', not decided yet' : ''}
              </span>
            ))}
          </li>
        ))}
        {payout ? (
          <li>
            {formatMoney(payout.amount, invoice.currency)} for the contractor:{' '}
            {PAYOUTS[payout.status]}
            {payout.reversed > 0
              ? `, ${formatMoney(payout.reversed, invoice.currency)} of it taken back`
              : ''}
            {payout.transfer ? <Number id={payout.transfer} /> : null}
          </li>
        ) : (
          <li>Nothing was sent to the contractor.</li>
        )}
      </ul>
      {invoice.problem ? <p className="text-slate-600">{invoice.problem}</p> : null}
      <div className="flex gap-3">
        {invoice.held && !invoice.problem ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              router.post(
                `/admin/money/invoices/${invoice.id}/release`,
                {},
                { preserveScroll: true }
              )
            }
          >
            It is sorted out, go on
          </Button>
        ) : null}
        {payout?.status === 'failed' && !invoice.held ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              router.post(`/admin/money/payouts/${payout.id}/retry`, {}, { preserveScroll: true })
            }
          >
            Send it again
          </Button>
        ) : null}
      </div>
    </Card>
  )
}

/** The number under which the provider's own pages have it. */
function Number({ id }: { id: string }) {
  return <span className="ml-1 font-mono text-xs break-all text-slate-500">{id}</span>
}
