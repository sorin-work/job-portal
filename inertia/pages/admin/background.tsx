import { router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import SchedulerState, { type SchedulerProps } from '~/components/scheduler_state'
import { Alert, Button, Card } from '~/components/ui'

type Props = {
  counts: Array<{ kind: string; status: 'waiting' | 'running' | 'failed'; total: number }>
  failed: Array<{
    id: number
    kind: string
    mail: string | null
    attempts: number
    error: string | null
    failedAt: string
  }>
  stuck: boolean
  scheduler: SchedulerProps
}

const KINDS: Record<string, string> = {
  mail: 'Emails',
  cv_import: 'Reading CVs',
  github_import: 'Reading from GitHub',
  scoring: 'Scoring interviews',
  scoring_own: "Scoring with a company's own model",
  vectors: 'Vectors for matching by meaning',
  payment_event: 'News from the payment provider',
  payout: 'Payouts to contractors',
  billing_event: 'News about plans of companies',
  billing_close: 'Ending plans of companies without people',
  webhook: 'Messages to webhooks',
}

const words = (name: string) => name.replaceAll('_', ' ')

function retry(id?: number) {
  router.post(`/admin/background${id ? `/${id}` : ''}/retry`, {}, { preserveScroll: true })
}

export default function AdminBackground({ counts, failed, stuck, scheduler }: Props) {
  const kinds = [...new Set(counts.map(({ kind }) => kind))]
  const total = (kind: string, status: string) =>
    counts.find((row) => row.kind === kind && row.status === status)?.total ?? 0

  return (
    <AppLayout title="Background work" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      {stuck ? (
        <div className="mb-4">
          <Alert kind="error">
            Work is waiting and nobody does it, so no email leaves the site. Start{' '}
            <code>node ace background:work</code>, or the worker service of the compose file.
          </Alert>
        </div>
      ) : null}
      <SchedulerState {...scheduler} />

      <Card className="mb-6 p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">Work</th>
              <th className="px-4 py-3">Waiting</th>
              <th className="px-4 py-3">Running</th>
              <th className="px-4 py-3">Failed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {kinds.map((kind) => (
              <tr key={kind}>
                <td className="px-4 py-2">{KINDS[kind] ?? words(kind)}</td>
                <td className="px-4 py-2">{total(kind, 'waiting')}</td>
                <td className="px-4 py-2">{total(kind, 'running')}</td>
                <td className="px-4 py-2">{total(kind, 'failed')}</td>
              </tr>
            ))}
            {kinds.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                  Nothing is waiting and nothing has failed.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      {failed.length ? (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Given up</h2>
            <Button variant="secondary" onClick={() => retry()}>
              Try all again
            </Button>
          </div>
          <Card className="p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Work</th>
                  <th className="px-4 py-3">Tries</th>
                  <th className="px-4 py-3">Error</th>
                  <th className="px-4 py-3">Last try</th>
                  <th className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {failed.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-2">
                      {job.mail
                        ? `Email: ${words(job.mail)}`
                        : (KINDS[job.kind] ?? words(job.kind))}
                    </td>
                    <td className="px-4 py-2">{job.attempts}</td>
                    <td className="px-4 py-2 font-mono text-xs break-all">{job.error}</td>
                    <td className="px-4 py-2 text-slate-600">
                      {new Date(job.failedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Button
                        variant="secondary"
                        aria-label={`Try job ${job.id} again`}
                        onClick={() => retry(job.id)}
                      >
                        Try again
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      ) : null}
    </AppLayout>
  )
}
