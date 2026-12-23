import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'
import { formatMoney } from '@domain/hourly_pay'

type Props = {
  kind: 'checkout' | 'account'
  id: string
  back: string
  status: string
  checkout: { amount: number; currency: string; invoice: string } | null
  actions: Array<{ action: string; label: string }>
}

/** Stands in for the pages of a real payment provider during development. */
export default function PaymentsMock({ kind, id, back, status, checkout, actions }: Props) {
  const title = kind === 'checkout' ? 'Test payment' : 'Test payout account'
  return (
    <AppLayout title={title}>
      <h1 className="mb-4 text-2xl font-semibold">{title}</h1>
      <Alert kind="info">
        No money moves here. The app runs with PAYMENTS_PROVIDER=mock; choose what should happen.
        Open this address again for what can happen later.
      </Alert>
      <Card className="mt-6 flex flex-col items-start gap-3">
        <p className="text-sm">
          {checkout
            ? `Invoice ${checkout.invoice}, ${formatMoney(checkout.amount, checkout.currency)}. `
            : ''}
          It is now: {status}
        </p>
        {actions.map(({ action, label }) => (
          <Button
            key={action}
            type="button"
            variant="secondary"
            onClick={() => router.post(`/payments/mock/${kind}/${id}`, { action })}
          >
            {label}
          </Button>
        ))}
        <Link href={back} className="text-sm text-brand-700 underline">
          Go back without doing anything
        </Link>
      </Card>
    </AppLayout>
  )
}
