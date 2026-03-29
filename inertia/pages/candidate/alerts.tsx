import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Select } from '~/components/ui'

type Alert = {
  id: number
  name: string
  query: string
  frequency: 'daily' | 'weekly'
  lastSentAt: string | null
}

export default function Alerts(props: { alerts: Alert[]; max: number }) {
  return (
    <AppLayout title="Job alerts">
      <h1 className="mb-2 text-2xl font-semibold">Job alerts</h1>
      <p className="mb-6 text-sm text-slate-600">
        We email you new adverts that match a saved search. To add one, search for jobs and use
        "Email me new jobs like these". Up to {props.max} alerts.
      </p>
      {props.alerts.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            No alerts yet.{' '}
            <Link href="/jobs" className="text-brand-700 underline">
              Start with a search
            </Link>
            .
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {props.alerts.map((alert) => (
              <li key={alert.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <Link
                    href={alert.query ? `/jobs?${alert.query}` : '/jobs'}
                    className="font-medium hover:underline"
                  >
                    {alert.name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {alert.lastSentAt
                      ? `Last checked ${new Date(alert.lastSentAt).toLocaleString()}`
                      : 'Not checked yet'}
                  </p>
                </div>
                <Select
                  name={`frequency-${alert.id}`}
                  aria-label="How often"
                  className="w-32"
                  value={alert.frequency}
                  onChange={(e) =>
                    router.put(
                      `/alerts/${alert.id}`,
                      { frequency: e.target.value },
                      { preserveScroll: true }
                    )
                  }
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </Select>
                <Button
                  type="button"
                  variant="link"
                  onClick={() => router.delete(`/alerts/${alert.id}`, { preserveScroll: true })}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </AppLayout>
  )
}
