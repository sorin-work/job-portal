import { useForm } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card } from '~/components/ui'

export default function Unsubscribe(props: { token: string; name: string | null }) {
  const form = useForm({})
  return (
    <AppLayout title="Stop a job alert">
      <div className="mx-auto max-w-md">
        <Card>
          {props.name ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                form.post(`/alerts/unsubscribe/${encodeURIComponent(props.token)}`)
              }}
              className="space-y-4"
            >
              <p className="text-sm text-slate-700">
                Stop the emails for <strong>{props.name}</strong>?
              </p>
              <Button disabled={form.processing}>Stop this alert</Button>
            </form>
          ) : (
            <p className="text-sm text-slate-700">This alert does not exist any more.</p>
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
