import { Link, router, usePoll } from '@inertiajs/react'
import { useEffect, useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { LimitBar } from '~/components/plan'
import { Alert, Button, Card } from '~/components/ui'
import type { Limited, Standing } from '@domain/plans'

type Props = {
  provider: string
  test: boolean
  isHouse: boolean
  plan: string
  bought: string | null
  standing: Standing
  waiting: boolean
  closing: boolean
  renewsAt: string | null
  endsAt: string | null
  graceEndsAt: string | null
  canManage: boolean
  mayBuy: boolean
  canChoose: boolean
  startsAgain: string
  usage: Array<{
    what: Limited
    label: string
    used: number
    limit: number | null
    why: string | null
  }>
  plans: Array<{
    key: string
    name: string
    limits: Array<{ label: string; limit: string }>
    price: string | null
    free: boolean
  }>
}

function day(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Looks again by itself for as long as the event usually takes, and then some. */
function Waiting() {
  const { stop } = usePoll(3000)
  useEffect(() => {
    const timer = setTimeout(stop, 2 * 60_000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <Alert kind="info">
      We are waiting for the confirmation of the payment provider. That usually takes a few seconds,
      and with a bank debit some days. Until then nothing changes. You can leave this page.
    </Alert>
  )
}

function Situation(props: Props) {
  const { standing, plan, bought, graceEndsAt, endsAt, renewsAt } = props
  if (standing === 'grace' && graceEndsAt) {
    return (
      <Alert kind="error">
        The last payment has failed. Everything stays as it is until {day(graceEndsAt)}. If the
        payment is still missing then, the limits of the free plan count for whatever is new. Look
        at the card and the open bill below.
      </Alert>
    )
  }
  if (standing === 'lapsed') {
    return (
      <Alert kind="error">
        The payment for {bought ?? 'your plan'} is missing, so the limits of the free plan count.
        What runs goes on. Settle the open bill below, and your plan is back.
      </Alert>
    )
  }
  if (standing === 'paused') {
    return (
      <Alert kind="info">
        {bought ?? 'Your plan'} is paused, so the limits of the free plan count. You can let it go
        on below.
      </Alert>
    )
  }
  if (endsAt) {
    return (
      <p className="text-sm text-slate-700">
        You have cancelled it. {plan} goes on until {day(endsAt)} and then the free plan counts.
        Adverts that are open stay open, and interviews that were sent out go on.
      </p>
    )
  }
  return renewsAt ? (
    <p className="text-sm text-slate-700">Paid until {day(renewsAt)}; then it renews.</p>
  ) : null
}

/** After a plan has ended only the bills are left there. */
function Manage({ provider, over }: { provider: string; over: boolean }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={() =>
          router.post(
            '/employer/billing/portal',
            {},
            { onStart: () => setBusy(true), onFinish: () => setBusy(false) }
          )
        }
      >
        {over ? 'See your bills' : 'Change the plan or the card'}
      </Button>
      <p className="text-xs text-slate-500">
        On the site of {provider}.
        {over
          ? null
          : ' You also see your bills there and can cancel. What you change there shows here after a few seconds.'}
      </p>
    </div>
  )
}

function Plans(props: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">Plans</h2>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {props.plans.map((plan) => (
          <li key={plan.key}>
            <Card className="flex h-full flex-col gap-3">
              <h3 className="font-semibold">{plan.name}</h3>
              <p className="text-sm text-slate-700">
                {plan.free
                  ? 'For everybody without a plan.'
                  : (plan.price ??
                    `You see the price on the site of ${props.provider} before you pay anything.`)}
              </p>
              <dl className="space-y-1 text-sm">
                {plan.limits.map(({ label, limit }) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="text-slate-600">{label}</dt>
                    <dd className="font-medium whitespace-nowrap">{limit}</dd>
                  </div>
                ))}
              </dl>
              {plan.free || !props.mayBuy || !props.canChoose || props.closing ? null : (
                <Button
                  type="button"
                  className="mt-auto"
                  disabled={busy || props.waiting}
                  aria-label={`Choose ${plan.name}`}
                  onClick={() =>
                    router.post(
                      '/employer/billing/checkout',
                      { plan: plan.key },
                      { onStart: () => setBusy(true), onFinish: () => setBusy(false) }
                    )
                  }
                >
                  Choose
                </Button>
              )}
            </Card>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">
        {props.mayBuy
          ? props.canChoose
            ? `You pay on the site of ${props.provider}, which charges you for every new period until you cancel. No card number comes to us.`
            : 'Choosing a plan needs a confirmed email address and a company that is not suspended.'
          : 'To change to another plan, use the button above.'}
      </p>
    </section>
  )
}

/** What the company may do, what it uses of that, and how to get more. */
export default function EmployerBilling(props: Props) {
  const { usage, plan } = props
  return (
    <AppLayout title="Plan" wide>
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="text-2xl font-semibold">Plan</h1>
      <p className="mt-1 mb-6 max-w-3xl text-sm text-slate-600">
        A limit only stops something new. Adverts that are open stay open, interviews that were sent
        out go on, and you can always read your applicants. Only owners see this page.
      </p>
      {props.isHouse ? (
        <Card>
          <p className="text-sm text-slate-700">This company runs the site and has no limits.</p>
        </Card>
      ) : (
        <div className="space-y-6">
          {props.test ? (
            <Alert kind="info">This is a test: no real money moves for a plan.</Alert>
          ) : null}
          {props.waiting ? <Waiting /> : null}
          {props.closing ? (
            <Alert kind="info">
              The plan this company had before is being ended. You can choose a new one in a few
              minutes.
            </Alert>
          ) : null}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Card className="space-y-4">
              <h2 className="text-lg font-semibold">
                <span className="font-normal text-slate-600">Your plan now:</span> {plan}
              </h2>
              <Situation {...props} />
              {props.canManage ? <Manage provider={props.provider} over={props.mayBuy} /> : null}
            </Card>
            <Card className="space-y-4">
              <h2 className="text-lg font-semibold">What you use</h2>
              {usage.map(({ what, label, used, limit, why }) => (
                <div key={what} className="space-y-1">
                  <LimitBar label={label} used={used} limit={limit} />
                  {why ? <p className="text-sm text-slate-700">{why}</p> : null}
                </div>
              ))}
              <p className="text-xs text-slate-500">
                Months are in UTC; the next one starts on {props.startsAgain}. An interview counts
                when it is sent out, and the same search counts once a month.
              </p>
            </Card>
          </div>
          <Plans {...props} />
        </div>
      )}
    </AppLayout>
  )
}
