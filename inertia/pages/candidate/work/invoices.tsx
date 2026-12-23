import { Link, useForm } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, Select } from '~/components/ui'
import WorkTabs from '~/components/work_nav'
import {
  BillingDetails,
  DraftList,
  InvoiceList,
  type DraftRow,
  type InvoiceRow,
} from '~/components/invoice'
import type { AccountStatus } from '@domain/invoices'

type Payouts = {
  provider: string
  test: boolean
  identity: boolean
  canVerify: boolean
  account: AccountStatus | null
  country: string | null
  countries: Array<{ code: string; name: string }>
}

type Props = {
  drafts: DraftRow[]
  invoices: InvoiceRow[]
  meta: { currentPage: number; lastPage: number }
  details: string
  payouts: Payouts | null
}

export default function ContractorInvoices(props: Props) {
  return (
    <AppLayout title="Invoices" wide>
      <h1 className="mb-2 text-2xl font-semibold">Work</h1>
      <p className="mb-6 text-sm text-slate-600">
        Invoices are made from your approved weeks. You or the company can make one, and it is not
        changed any more once it is there.
      </p>
      <WorkTabs side="contractor" />
      <h2 className="mb-3 text-lg font-semibold">Approved and on no invoice yet</h2>
      <Card className="mb-8 py-3">
        <DraftList drafts={props.drafts} side="contractor" />
      </Card>
      <h2 className="mb-3 text-lg font-semibold">What you have earned</h2>
      <Card className="mb-8 py-3">
        <InvoiceList invoices={props.invoices} meta={props.meta} side="contractor" />
      </Card>
      <h2 className="mb-3 text-lg font-semibold">How you are paid</h2>
      <Card className="mb-8">
        {props.payouts ? (
          <PayoutSetUp payouts={props.payouts} />
        ) : (
          <p className="text-sm text-slate-600">
            Companies pay you directly, outside this site. Agree with them how, and look here
            whether they have marked an invoice as paid.
          </p>
        )}
      </Card>
      <h2 className="mb-3 text-lg font-semibold">Your details on invoices</h2>
      <Card>
        <BillingDetails details={props.details} side="contractor" />
      </Card>
    </AppLayout>
  )
}

function PayoutSetUp({ payouts }: { payouts: Payouts }) {
  const { provider, identity, account } = payouts
  const ready = identity && account === 'ready'
  return (
    <div className="space-y-4 text-sm">
      <p className="text-slate-600">
        Companies can pay you through this site with {provider}. It sends the money to your bank
        account. For that we need two things, once:
      </p>
      <ol className="list-decimal space-y-4 pl-5">
        <li>
          <p className="font-medium">
            Your confirmed identity: {identity ? 'done' : 'still missing'}
          </p>
          {!identity ? (
            payouts.canVerify ? (
              <p className="text-slate-600">
                The name on your document has to be the name on your profile.{' '}
                <Link href="/profile" className="text-brand-700 underline">
                  Confirm it on your profile
                </Link>
              </p>
            ) : (
              <p className="text-slate-600">
                Only accounts of candidates can have their identity confirmed, so companies pay you
                outside this site.
              </p>
            )
          ) : null}
        </li>
        <li>
          <p className="font-medium">
            A payout account at {provider}: {ACCOUNTS[account ?? 'none']}
          </p>
          <Account payouts={payouts} />
        </li>
      </ol>
      {ready ? <p className="text-green-800">Everything is there. Companies can pay you.</p> : null}
      {payouts.test ? (
        <p className="text-purple-800">This is a test. No real money moves.</p>
      ) : null}
    </div>
  )
}

const ACCOUNTS: Record<AccountStatus | 'none', string> = {
  none: 'not there yet',
  incomplete: 'something is missing',
  checking: 'being checked',
  ready: 'ready',
  closed: 'closed',
}

function Account({ payouts }: { payouts: Payouts }) {
  const { provider, account } = payouts
  const { data, setData, post, processing, errors } = useForm({ country: payouts.country ?? '' })
  // Not a link of Inertia: these addresses lead to another site.
  if (account === 'ready') {
    return (
      <a href="/work/payouts/open?page=dashboard" className="text-brand-700 underline">
        See your payouts or change your bank account at {provider}
      </a>
    )
  }
  if (account === 'incomplete' || account === 'checking') {
    return (
      <p className="flex flex-wrap gap-4">
        <a href="/work/payouts/open?page=setup" className="text-brand-700 underline">
          Go on at {provider}
        </a>
        <a href="/work/payouts/return" className="text-brand-700 underline">
          Look again
        </a>
      </p>
    )
  }
  return (
    <form
      className="mt-2 max-w-sm space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        post('/work/payouts/setup')
      }}
    >
      <Field
        label="Country you live in"
        name="country"
        error={errors.country}
        hint={`We tell ${provider} this and your email address. Your bank details you enter there; this site never sees them.`}
      >
        <Select
          name="country"
          value={data.country}
          onChange={(event) => setData('country', event.target.value)}
        >
          <option value="">Choose</option>
          {payouts.countries.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Button disabled={processing}>Set up payouts</Button>
    </form>
  )
}
