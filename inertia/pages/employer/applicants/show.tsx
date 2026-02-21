import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import { STAGE_LABELS } from '@domain/pipeline'

type Status = keyof typeof STAGE_LABELS

export type ApplicationDetail = {
  id: number
  status: Status
  name: string
  email: string | null
  phone: string | null
  headline: string | null
  coverLetter: string | null
  createdAt: string
  withdrawnAt: string | null
  anonymised: boolean
  cv: { name: string; url: string } | null
  answers: Array<{ prompt: string; answer: string }>
  moves: Status[]
  history: Array<{ id: number; from: Status | null; to: Status; by: string; at: string }>
}

type Props = {
  application: ApplicationDetail
  job: { id: number; title: string }
}

export default function ApplicantShow({ application, job }: Props) {
  return (
    <AppLayout title={`${application.name}: ${job.title}`} wide>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{application.name}</h1>
        <StatusBadge status={application.status} label={STAGE_LABELS[application.status]} />
      </div>

      {application.anonymised ? (
        <div className="mb-4">
          <Alert kind="info">
            The candidate deleted their account. Their details and documents were removed.
          </Alert>
        </div>
      ) : application.withdrawnAt ? (
        <div className="mb-4">
          <Alert kind="info">
            The candidate withdrew this application on{' '}
            {new Date(application.withdrawnAt).toLocaleDateString()}.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-6 md:col-span-2">
          <Card>
            <h2 className="mb-2 font-semibold">Cover letter</h2>
            {application.coverLetter ? (
              <p className="text-sm whitespace-pre-line text-slate-800">
                {application.coverLetter}
              </p>
            ) : (
              <p className="text-sm text-slate-500">No cover letter.</p>
            )}
          </Card>
          {application.answers.length > 0 ? (
            <Card>
              <h2 className="mb-3 font-semibold">Screening answers</h2>
              <dl className="space-y-3 text-sm">
                {application.answers.map((answer) => (
                  <div key={answer.prompt}>
                    <dt className="font-medium text-slate-700">{answer.prompt}</dt>
                    <dd className="whitespace-pre-line text-slate-800">
                      {answer.answer === 'yes'
                        ? 'Yes'
                        : answer.answer === 'no'
                          ? 'No'
                          : answer.answer}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>
          ) : null}
        </div>

        <aside className="space-y-6">
          {application.moves.length > 0 ? (
            <Card>
              <h2 className="mb-3 font-semibold">Move to</h2>
              <div className="flex flex-wrap gap-2">
                {application.moves.map((stage) => (
                  <Button
                    key={stage}
                    type="button"
                    variant={stage === 'rejected' ? 'danger' : 'secondary'}
                    onClick={() => {
                      const question =
                        stage === 'rejected'
                          ? `Reject ${application.name}? They get an email.`
                          : null
                      if (question && !confirm(question)) return
                      router.post(
                        `/employer/applications/${application.id}/status`,
                        { status: stage },
                        { preserveScroll: true }
                      )
                    }}
                  >
                    {STAGE_LABELS[stage]}
                  </Button>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Interview, offer, hired and rejected send the candidate an email.
              </p>
            </Card>
          ) : null}
          <Card>
            <dl className="space-y-2 text-sm">
              {application.headline ? (
                <div>
                  <dt className="text-slate-500">Headline</dt>
                  <dd>{application.headline}</dd>
                </div>
              ) : null}
              {application.email ? (
                <div>
                  <dt className="text-slate-500">Email</dt>
                  <dd>
                    <a href={`mailto:${application.email}`} className="text-brand-700 underline">
                      {application.email}
                    </a>
                  </dd>
                </div>
              ) : null}
              {application.phone ? (
                <div>
                  <dt className="text-slate-500">Phone</dt>
                  <dd>{application.phone}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-slate-500">Applied</dt>
                <dd>{new Date(application.createdAt).toLocaleString()}</dd>
              </div>
              {application.cv ? (
                <div>
                  <dt className="text-slate-500">CV</dt>
                  <dd>
                    <a href={application.cv.url} className="text-brand-700 underline">
                      {application.cv.name}
                    </a>
                  </dd>
                </div>
              ) : null}
            </dl>
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">History</h2>
            <ol className="space-y-2 text-sm">
              {application.history.map((change) => (
                <li key={change.id}>
                  <span className="font-medium">{STAGE_LABELS[change.to]}</span>
                  <span className="block text-xs text-slate-500">
                    {change.by}, {new Date(change.at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </aside>
      </div>
    </AppLayout>
  )
}
