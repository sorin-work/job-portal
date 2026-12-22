import { router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'

const OUTCOMES = [
  ['matches', 'Document is fine'],
  ['differs', 'Document is fine, but has another name'],
  ['failed', 'Document has expired'],
  ['processing', 'Still being checked'],
] as const

/**
 * Stands in for the page of a real provider during development.
 */
export default function IdentityMock({ session }: { session: string }) {
  return (
    <AppLayout title="Test identity check">
      <h1 className="mb-4 text-2xl font-semibold">Test identity check</h1>
      <Alert kind="info">
        This is not a real check. The app runs with IDENTITY_PROVIDER=mock; choose how it should
        end.
      </Alert>
      <Card className="mt-6 flex flex-col items-start gap-3">
        {OUTCOMES.map(([outcome, label]) => (
          <Button
            key={outcome}
            type="button"
            variant="secondary"
            onClick={() => router.post(`/identity/mock/${session}`, { outcome })}
          >
            {label}
          </Button>
        ))}
        <p className="text-xs text-slate-500">
          After “still being checked”, open this address again to finish.
        </p>
      </Card>
    </AppLayout>
  )
}
