import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Card } from '~/components/ui'
import { CodeBlock } from '~/components/code_editor'
import { describeAttempt, describeResults, type ExerciseState } from '~/components/exercise_card'
import TestResults, { type ShownTest } from '~/components/test_results'
import { CODE_LANGUAGES, type CodeLanguage, type RunKind, type RunStatus } from '@domain/coding'

type Report = {
  html: string
  language: CodeLanguage | null
  code: string | null
  visibleTests: ShownTest[]
  hiddenTests: ShownTest[]
  runs: Array<{
    id: number
    kind: RunKind
    status: RunStatus
    language: CodeLanguage
    at: string
    visible: { passed: number; total: number } | null
  }>
  openRun: { id: number; language: CodeLanguage; code: string; tests: ShownTest[] } | null
}

type Props = {
  application: { id: number; name: string }
  job: { id: number; title: string }
  exercise: ExerciseState & { report: Report | null }
}

function describeRun(run: Report['runs'][number]) {
  if (run.status === 'done' && run.visible) {
    return `${run.visible.passed} of ${run.visible.total} example tests passed`
  }
  if (run.status === 'unavailable') return 'The runner did not answer; the clock was stopped'
  if (run.status === 'failed') return 'The runner failed on this code'
  return 'Not run yet'
}

function RunHistory({
  application,
  report,
}: {
  application: Props['application']
  report: Report
}) {
  const { runs, openRun } = report
  const page = `/employer/applications/${application.id}/exercise`
  if (runs.length === 0) return <p className="text-sm text-slate-500">The code was never run.</p>
  return (
    <ol className="space-y-3 text-sm">
      {runs.map((run, index) => {
        const open = openRun?.id === run.id
        return (
          <li key={run.id} className="border-l-2 border-slate-200 pl-3">
            <div className="flex flex-wrap justify-between gap-2">
              <span>
                <span className="font-medium">
                  {run.kind === 'final' ? 'At the end' : `Run ${index + 1}`}
                </span>
                , {new Date(run.at).toLocaleString()}, {CODE_LANGUAGES[run.language]}
                <span className="block text-slate-600">{describeRun(run)}</span>
              </span>
              <Link
                href={open ? page : `${page}?run=${run.id}`}
                preserveScroll
                className="text-brand-700 underline"
                aria-expanded={open}
              >
                {open ? 'Close' : 'Show the code'}
              </Link>
            </div>
            {open ? (
              <div className="mt-3 space-y-3">
                <CodeBlock label="The code of this run" code={openRun.code} />
                <TestResults label="Example" tests={openRun.tests} />
              </div>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}

/** What an applicant handed in, for people to read and talk about. */
export default function ApplicantExercise({ application, job, exercise }: Props) {
  const { attempt, report } = exercise
  return (
    <AppLayout title={`Coding exercise: ${application.name}`} wide>
      <Link
        href={`/employer/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {application.name}
      </Link>
      <h1 className="text-2xl font-semibold">Coding exercise: {application.name}</h1>
      <p className="mb-6 text-slate-600">{job.title}</p>

      {!attempt ? (
        <Alert kind="info">No exercise was sent to this applicant.</Alert>
      ) : (
        <div className="space-y-6">
          <Card>
            <p className="text-sm text-slate-800">{describeAttempt(attempt)}</p>
            {report ? (
              <>
                <p className="mt-1 text-sm text-slate-800">{describeResults(attempt.final)}</p>
                {attempt.minutes ? (
                  <p className="mt-1 text-xs text-slate-500">
                    {attempt.minutesUsed} of {attempt.minutes} minutes used.
                  </p>
                ) : null}
                <p className="mt-3 text-xs text-slate-500">
                  Passed tests say that the program printed the right thing, not how good the code
                  is or how it was written. Read it, and ask about it. Nothing here moves the
                  application.
                </p>
              </>
            ) : null}
          </Card>
          {report ? (
            <>
              <Card>
                <h2 className="mb-3 font-semibold">
                  The code{report.language ? ` (${CODE_LANGUAGES[report.language]})` : ''}
                </h2>
                {report.code ? (
                  <CodeBlock label="The code" code={report.code} />
                ) : (
                  <p className="text-sm text-slate-500">Nothing was written.</p>
                )}
              </Card>
              <Card>
                <h2 className="mb-3 font-semibold">Example tests</h2>
                <TestResults label="Example" tests={report.visibleTests} />
              </Card>
              {report.hiddenTests.length ? (
                <Card>
                  <h2 className="mb-1 font-semibold">Hidden tests</h2>
                  <p className="mb-3 text-xs text-slate-500">
                    The candidate knows that there are some, but not what they are or how they
                    ended.
                  </p>
                  <TestResults label="Hidden test" tests={report.hiddenTests} />
                </Card>
              ) : null}
              <Card>
                <h2 className="mb-3 font-semibold">All runs</h2>
                <RunHistory application={application} report={report} />
              </Card>
              <Card>
                <details>
                  <summary className="cursor-pointer font-semibold">
                    The task as it was when they started
                  </summary>
                  <div
                    className="prose-job mt-3 space-y-3 text-sm text-slate-800"
                    dangerouslySetInnerHTML={{ __html: report.html }}
                  />
                </details>
              </Card>
            </>
          ) : null}
        </div>
      )}
    </AppLayout>
  )
}
