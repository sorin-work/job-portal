import { Link, useForm, usePage } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card } from '~/components/ui'

export default function StopEmails({ what }: { what: string | null }) {
  // With the signature, which says whose choice it is.
  const { url } = usePage()
  const form = useForm({})
  return (
    <AppLayout title="Stop emails">
      <div className="mx-auto max-w-md">
        <Card>
          {what ? (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                form.post(url)
              }}
              className="space-y-4"
            >
              <p className="text-sm text-slate-700">
                Stop <strong>{what}</strong>? You still find the news at the bell on this site.
              </p>
              <Button disabled={form.processing}>Stop them</Button>
            </form>
          ) : (
            <p className="text-sm text-slate-700">
              This link does not work. Sign in and{' '}
              <Link href="/notifications/settings" className="text-brand-700 underline">
                choose what you get by email
              </Link>
              .
            </p>
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
