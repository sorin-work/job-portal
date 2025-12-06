import { useForm } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card } from '~/components/ui'

export default function VerifyNotice(props: { email: string }) {
  const form = useForm({})
  return (
    <AppLayout title="Confirm your email">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-2xl font-semibold">Confirm your email address</h1>
        <Card>
          <p className="text-sm text-slate-700">
            We sent a link to <strong>{props.email}</strong>. Open it to confirm the address. You
            need a confirmed address to apply for jobs or to publish adverts.
          </p>
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault()
              form.post('/verify-email/resend')
            }}
          >
            <Button variant="secondary" disabled={form.processing}>
              Send the link again
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
