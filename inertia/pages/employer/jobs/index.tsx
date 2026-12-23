import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, cx } from '~/components/ui'
import { ClientLine } from '~/components/house'
import { LabelsLink } from '~/components/labels'
import StatusBadge from '~/components/status_badge'
import { useMay } from '~/lib/use_may'
import { REMOTE_POLICIES, type RemotePolicy } from '@domain/job_options'

type Row = {
  applicants: number
  newApplicants: number
  id: number
  title: string
  status: string
  location: string | null
  client: string | null
  remotePolicy: RemotePolicy
  publishedAt: string | null
  expiresAt: string | null
  updatedAt: string
  path: string
  hidden: boolean
  actions: string[]
}

const tabs = [
  { key: null, label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'published', label: 'Published' },
  { key: 'closed', label: 'Closed' },
  { key: 'expired', label: 'Expired' },
]

function date(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : ''
}

export default function EmployerJobs(props: {
  jobs: Row[]
  status: string | null
  counts: Record<string, number>
}) {
  const may = useMay()
  const total = Object.values(props.counts).reduce((a, b) => a + b, 0)

  return (
    <AppLayout title="Your adverts" wide>
      <div className="mb-6 flex items-center justify-between">
        <div className="flex flex-wrap items-baseline gap-4">
          <h1 className="text-2xl font-semibold">Your adverts</h1>
          <LabelsLink />
        </div>
        {may('adverts.create') ? (
          <Link
            href="/employer/jobs/new"
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            New advert
          </Link>
        ) : null}
      </div>

      <nav className="mb-4 flex gap-4 border-b border-slate-200 text-sm">
        {tabs.map((tab) => (
          <Link
            key={tab.label}
            href={tab.key ? `/employer/jobs?status=${tab.key}` : '/employer/jobs'}
            className={cx(
              '-mb-px border-b-2 px-1 pb-2',
              props.status === tab.key
                ? 'border-brand-600 font-medium text-brand-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            )}
          >
            {tab.label} ({tab.key ? (props.counts[tab.key] ?? 0) : total})
          </Link>
        ))}
      </nav>

      {props.jobs.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            {may('adverts.create')
              ? 'No adverts here yet.'
              : 'None of the adverts given to you is here.'}
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Advert</th>
                <th className="px-4 py-3">Applicants</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Runs until</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {props.jobs.map((job) => (
                <tr key={job.id}>
                  <td className="px-4 py-3">
                    <Link
                      href={`/employer/jobs/${job.id}/applicants`}
                      className="font-medium hover:underline"
                    >
                      {job.title}
                    </Link>
                    <ClientLine client={job.client} />
                    <span className="block text-slate-500">
                      {[job.location, REMOTE_POLICIES[job.remotePolicy]]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {job.applicants}
                    {job.newApplicants > 0 ? (
                      <span className="ml-1 rounded bg-brand-100 px-1.5 text-xs text-brand-800">
                        {job.newApplicants} new
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={job.status} />
                    {job.hidden ? (
                      <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">
                        hidden by a moderator
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {job.status === 'published' ? date(job.expiresAt) : ''}
                  </td>
                  <td className="space-x-3 px-4 py-3 text-right whitespace-nowrap">
                    {job.actions.includes('publish') ? (
                      <Button
                        type="button"
                        variant="link"
                        onClick={() => router.post(`/employer/jobs/${job.id}/publish`)}
                      >
                        Publish
                      </Button>
                    ) : null}
                    {job.actions.includes('close') ? (
                      <Button
                        type="button"
                        variant="link"
                        onClick={() => {
                          if (confirm('Close this advert? It stops taking applications.')) {
                            router.post(`/employer/jobs/${job.id}/close`)
                          }
                        }}
                      >
                        Close
                      </Button>
                    ) : null}
                    {job.actions.includes('reopen') ? (
                      <Button
                        type="button"
                        variant="link"
                        onClick={() => router.post(`/employer/jobs/${job.id}/reopen`)}
                      >
                        Put back up
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </AppLayout>
  )
}
