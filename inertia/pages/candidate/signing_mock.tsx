import { router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'

/** Stands in for the page of a signing provider during development. */
export default function SigningMock({ session }: { session: string }) {
  const end = (outcome: string) => router.post(`/signing/mock/${session}`, { outcome })
  return (
    <AppLayout title="Test signature">
      <h1 className="mb-4 text-2xl font-semibold">Test signature</h1>
      <Alert kind="info">
        This is not a real signature. The app runs with SIGNING_PROVIDER=mock; choose how it should
        end.
      </Alert>
      <Card className="mt-6 flex flex-col items-start gap-3">
        <Button type="button" onClick={() => end('sign')}>
          Sign the offer
        </Button>
        <Button type="button" variant="secondary" onClick={() => end('refuse')}>
          Do not sign
        </Button>
      </Card>
    </AppLayout>
  )
}
