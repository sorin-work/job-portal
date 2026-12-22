import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import { Button, Card, cx } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import { OwnAdvertNote } from '~/components/house'
import { askReason } from '~/components/reason_prompt'

type Group = {
  job: {
    id: number
    title: string
    path: string
    status: string
    hidden: boolean
    byYou: boolean
    company: { id: number; name: string; suspended: boolean; isHouse: boolean }
  }
  reports: Array<{
    id: number
    reason: string
    details: string | null
    reporter: string
    at: string
  }>
}

type Props = { status: string; groups: Group[]; counts: Record<string, number> }

export default function AdminReports(props: Props) {
  return (
    <AppLayout title="Reports" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      <div className="mb-4 flex gap-3 text-sm">
        {['open', 'actioned', 'dismissed'].map((status) => (
          <Link
            key={status}
            href={`/admin/reports?status=${status}`}
            className={cx(
              'rounded-full px-3 py-1',
              props.status === status ? 'bg-brand-600 text-white' : 'bg-white text-slate-700'
            )}
          >
            {status} ({props.counts[status] ?? 0})
          </Link>
        ))}
      </div>

      {props.groups.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">Nothing here.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {props.groups.map((group) => (
            <Card key={group.job.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <a href={group.job.path} className="font-semibold hover:underline">
                    {group.job.title}
                  </a>{' '}
                  <StatusBadge
                    status={group.job.hidden ? 'rejected' : group.job.status}
                    label={group.job.hidden ? 'hidden' : group.job.status}
                  />
                  <p className="text-sm text-slate-600">
                    {group.job.company.name}
                    {group.job.company.suspended ? ' (suspended)' : ''} · {group.reports.length}{' '}
                    {group.reports.length === 1 ? 'report' : 'reports'}
                  </p>
                </div>
                {props.status === 'open' ? (
                  <div className="flex gap-2">
                    {group.job.hidden ? null : (
                      <Button
                        type="button"
                        variant="danger"
                        onClick={() => {
                          const reason = askReason('Why hide this advert? The company sees this.')
                          if (reason) router.post(`/admin/jobs/${group.job.id}/hide`, { reason })
                        }}
                      >
                        Hide advert
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => router.post(`/admin/reports/${group.job.id}/dismiss`)}
                    >
                      Dismiss
                    </Button>
                  </div>
                ) : group.job.hidden ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => router.post(`/admin/jobs/${group.job.id}/unhide`)}
                  >
                    Show again
                  </Button>
                ) : null}
              </div>
              {group.job.company.isHouse ? (
                <OwnAdvertNote company={group.job.company.name} byYou={group.job.byYou} />
              ) : null}
              <ul className="mt-3 space-y-2 text-sm">
                {group.reports.map((report) => (
                  <li key={report.id} className="rounded-md bg-slate-50 p-3">
                    <span className="font-medium">{report.reason}</span>
                    {report.details ? (
                      <p className="mt-1 whitespace-pre-line">{report.details}</p>
                    ) : null}
                    <p className="mt-1 text-xs text-slate-500">
                      {report.reporter}, {new Date(report.at).toLocaleString()}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </AppLayout>
  )
}
