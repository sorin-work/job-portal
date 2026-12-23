import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card } from '~/components/ui'
import PracticeLink from '~/components/practice_link'
import { GENERAL_VALID_MONTHS } from '@domain/general_interview'

type Row = {
  field: string
  label: string
  offered: boolean
  current: { id: number; finishedAt: string; validUntil: string; valid: boolean } | null
  running: { id: number } | null
  broken: { id: number; technical: boolean } | null
  retakeFrom: string | null
  applications: Array<{ id: number; job: string; company: string }>
}

const date = (value: string) => new Date(value).toLocaleDateString()

function describe({ current, running, broken, retakeFrom, offered }: Row): string {
  const lines = []
  if (current) {
    lines.push(
      current.valid
        ? `Taken on ${date(current.finishedAt)}. You can attach it to applications until ${date(current.validUntil)}.`
        : `Taken on ${date(current.finishedAt)}. It ran out on ${date(current.validUntil)}: applications it is attached to keep it, and it cannot be attached to new ones.`
    )
  }
  if (running) lines.push('You have started one that is not finished.')
  else if (broken) {
    lines.push(
      broken.technical
        ? 'The last one stopped for a technical reason. It does not count, and you can take it again.'
        : 'The last one ended before there was enough to show. No company sees it.'
    )
  }
  if (!offered) lines.push('It is not offered at the moment.')
  else if (retakeFrom && !running) lines.push(`You can take it again from ${date(retakeFrom)}.`)
  return lines.join(' ') || 'You have not taken it.'
}

function FieldCard({ row }: { row: Row }) {
  const [busy, setBusy] = useState(false)
  const { field, label, current, running, broken } = row
  const url = `/profile/interviews/${field}`
  const canStart = !running && row.offered && !row.retakeFrom
  const busyWhile = { onStart: () => setBusy(true), onFinish: () => setBusy(false) }

  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">{label}</h2>
      <p className="text-sm text-slate-700">{describe(row)}</p>
      {row.applications.length ? (
        <div className="mt-3 text-sm">
          <p className="text-slate-600">Attached to:</p>
          <ul className="list-disc pl-5">
            {row.applications.map((application) => (
              <li key={application.id}>
                <Link href={`/applications/${application.id}`} className="text-brand-700 underline">
                  {application.job}, {application.company}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        {running ? (
          <Link
            href={`/interviews/${running.id}`}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Continue
          </Link>
        ) : canStart ? (
          <Button
            type="button"
            variant={current ? 'secondary' : 'primary'}
            disabled={busy}
            aria-label={`See how the interview ${label} works`}
            onClick={() => router.post(url, {}, busyWhile)}
          >
            {current ? 'Take it again' : 'See how it works'}
          </Button>
        ) : null}
        {current ? (
          <Link
            href={`/interviews/${current.id}`}
            aria-label={`Read your interview ${label}`}
            className="text-sm text-brand-700 underline"
          >
            Read what you wrote
          </Link>
        ) : null}
        {current || broken || running ? (
          <Button
            type="button"
            variant="link"
            disabled={busy}
            aria-label={`Delete your interview ${label}`}
            onClick={() => {
              const question =
                'Delete everything you wrote in this interview, with its scores? It disappears from every application it is attached to. When you can take the next one does not change.'
              if (confirm(question)) router.delete(url, busyWhile)
            }}
          >
            Delete
          </Button>
        ) : null}
      </div>
    </Card>
  )
}

export default function GeneralInterviews(props: { interviews: Row[]; practice: boolean }) {
  const { interviews } = props
  return (
    <AppLayout title="General interviews">
      <Link href="/profile" className="text-sm text-brand-700 hover:underline">
        Your profile
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">General interviews</h1>
      <p className="mb-6 text-sm text-slate-600">
        A written interview about your field, asked by an AI model at any hour. You take it once and
        attach it to the applications you like, for {GENERAL_VALID_MONTHS} months. No company knows
        about it where you do not. It replaces nothing: a company may still invite you to an
        interview of its own.
      </p>
      <PracticeLink offered={props.practice} />
      {interviews.length ? (
        <div className="space-y-6">
          {interviews.map((row) => (
            <FieldCard key={row.field} row={row} />
          ))}
        </div>
      ) : (
        <Card>
          <p className="text-sm text-slate-700">None is offered at the moment.</p>
        </Card>
      )}
    </AppLayout>
  )
}
