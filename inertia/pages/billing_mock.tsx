import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'

type Props = {
  kind: 'checkout' | 'customer'
  id: string
  back: string
  status: string
  plan: string | null
  actions: Array<{ action: string; label: string }>
  others: Array<{ key: string; name: string }>
}

/** Stands in for the pages of a real provider for plans during development. */
export default function BillingMock({ kind, id, back, status, plan, actions, others }: Props) {
  const title = kind === 'checkout' ? 'Test checkout' : 'Test customer portal'
  const press = (data: { action: string } | { plan: string }) =>
    router.post(`/billing/mock/${kind}/${id}`, data)
  return (
    <AppLayout title={title}>
      <h1 className="mb-4 text-2xl font-semibold">{title}</h1>
      <Alert kind="info">
        No money moves here. The app runs with BILLING_PROVIDER=mock; choose what should happen.
      </Alert>
      <Card className="mt-6 flex flex-col items-start gap-3">
        <p className="text-sm">
          {plan ? `Plan ${plan}. ` : ''}It is now: {status}
        </p>
        {others.map(({ key, name }) => (
          <Button key={key} type="button" variant="secondary" onClick={() => press({ plan: key })}>
            Change to {name}
          </Button>
        ))}
        {actions.map(({ action, label }) => (
          <Button key={action} type="button" variant="secondary" onClick={() => press({ action })}>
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
