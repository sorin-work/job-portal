import { Link } from '@inertiajs/react'
import AdminNav from '~/components/admin_nav'
import AppLayout from '~/layouts/app_layout'
import { Alert, Card } from '~/components/ui'

type Props = {
  available: boolean
  fields: Array<{
    field: string
    label: string
    version: number | null
    enabled: boolean
    savedAt: string | null
  }>
}

export default function AdminGeneralInterviews({ available, fields }: Props) {
  return (
    <AppLayout title="General interviews" wide>
      <AdminNav />
      <h1 className="mb-2 text-2xl font-semibold">General interviews</h1>
      <p className="mb-6 text-sm text-slate-600">
        One per field. Candidates take it from their profile and attach it to the applications they
        like. What it asks about is decided here, for every company.
      </p>
      {available ? null : (
        <div className="mb-6">
          <Alert kind="info">No AI model is set up, so nobody can take one right now.</Alert>
        </div>
      )}
      <Card>
        <ul className="divide-y divide-slate-100">
          {fields.map(({ field, label, version, enabled, savedAt }) => (
            <li key={field} className="flex flex-wrap items-baseline justify-between gap-4 py-3">
              <div>
                <p className="font-medium">{label}</p>
                <p className="text-sm text-slate-600">
                  {version === null
                    ? 'Not set up. Nobody can take it.'
                    : `Version ${version} of ${new Date(savedAt!).toLocaleDateString()}, ${enabled ? 'on' : 'switched off'}`}
                </p>
              </div>
              <Link
                href={`/admin/interviews/${field}`}
                aria-label={`${version === null ? 'Set up' : 'Edit'} ${label}`}
                className="text-sm text-brand-700 underline"
              >
                {version === null ? 'Set up' : 'Edit'}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </AppLayout>
  )
}
