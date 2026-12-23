import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { StepBadge, type SignedLine, type StepLine, type Work } from '~/components/project_start'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'
import { formatCalendarDate } from '@domain/availability'
import type { ProjectState } from '@domain/projects'
import {
  DOCUMENT_KEEP_DAYS,
  STEP_KINDS,
  STEP_LIMITS,
  type DocumentStatus,
  type StepState,
} from '@domain/project_start'

type Step = StepLine & {
  state: StepState
  document: {
    id: number
    status: DocumentStatus
    name: string
    about: string
    at: string
    checkedAt: string | null
    reason: string | null
    file: boolean
  } | null
  agreements: SignedLine[]
}

type Props = {
  project: { id: number; title: string; state: ProjectState }
  person: {
    id: number
    name: string
    startsOn: string
    application: number | null
    ready: boolean
    isMe: boolean
    work: Work
  }
  steps: Step[]
}

const day = (value: string) => new Date(value).toLocaleDateString()

function Check({ url, name }: { url: string; name: string }) {
  const [refusing, setRefusing] = useState(false)
  const form = useForm({ accepted: false, reason: '' })
  const check = (accepted: boolean) => {
    form.transform(({ reason }) => (accepted ? { accepted } : { accepted, reason }))
    form.post(`${url}/check`, { preserveScroll: true })
  }
  if (!refusing) {
    return (
      <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={form.processing} onClick={() => check(true)}>
          Accept
        </Button>
        <Button type="button" variant="secondary" onClick={() => setRefusing(true)}>
          Do not accept
        </Button>
      </div>
    )
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        check(false)
      }}
    >
      <Field
        label="Reason"
        name="reason"
        error={form.errors.reason}
        hint={`${name} reads it and can hand in another one. The file is deleted now.`}
      >
        <TextInput
          name="reason"
          maxLength={STEP_LIMITS.reason}
          value={form.data.reason}
          onChange={(event) => form.setData('reason', event.target.value)}
          autoFocus
          required
        />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button variant="danger" disabled={form.processing || form.data.reason.trim().length < 3}>
          Do not accept
        </Button>
        <Button type="button" variant="secondary" onClick={() => setRefusing(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function StepOfPerson(props: Props & { step: Step }) {
  const { project, person, step } = props
  const [busy, setBusy] = useState(false)
  const base = `/employer/projects/${project.id}/start`
  const { document, state } = step
  const mayAct = project.state !== 'over' && !person.isMe
  const send = (what: 'tick' | 'waive', data: Record<string, boolean>) =>
    router.post(`${base}/people/${person.id}/steps/${step.id}/${what}`, data, {
      preserveScroll: true,
      onStart: () => setBusy(true),
      onFinish: () => setBusy(false),
    })
  const isOurs = step.kind === 'todo' && step.tickedBy === 'company'
  const settled = state === 'done' || state === 'waived'
  return (
    <li className="space-y-3 px-5 py-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium break-words">{step.title}</p>
          <p className="break-words text-slate-600">
            {step.test ? `${STEP_KINDS.test}: ${step.test}` : STEP_KINDS[step.kind]}
          </p>
        </div>
        <StepBadge state={state} />
      </div>
      {document && document.status !== 'refused' ? (
        <p className="break-words">
          {document.file ? (
            <a
              href={`${base}/documents/${document.id}`}
              className="font-medium text-brand-700 underline"
            >
              {document.name}
            </a>
          ) : (
            document.name
          )}{' '}
          <span className="text-slate-600">
            ({document.about}), handed in on {day(document.at)}
            {document.checkedAt ? `, accepted on ${day(document.checkedAt)}` : ''}
            {document.file
              ? document.checkedAt
                ? `. The file is deleted ${DOCUMENT_KEEP_DAYS} days after that`
                : ''
              : '. The file is deleted'}
          </span>
        </p>
      ) : null}
      {document?.status === 'refused' ? (
        <p className="break-words text-slate-600">
          Not accepted on {day(document.checkedAt!)}: {document.reason}
        </p>
      ) : null}
      {step.agreements.map((signed) => (
        <p key={signed.id}>
          <Link href={`${base}/agreements/${signed.id}`} className="text-brand-700 underline">
            Version {signed.version}, signed on {day(signed.signedAt)}
          </Link>
        </p>
      ))}
      {mayAct ? (
        <>
          {state === 'check' && document ? (
            <Check url={`${base}/documents/${document.id}`} name={person.name} />
          ) : null}
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {isOurs && state !== 'waived' ? (
              <Button
                type="button"
                variant={state === 'done' ? 'link' : 'secondary'}
                className={state === 'done' ? 'px-0!' : undefined}
                disabled={busy}
                aria-label={`${state === 'done' ? 'Not done after all' : 'Done'}: ${step.title}`}
                onClick={() => send('tick', { done: state !== 'done' })}
              >
                {state === 'done' ? 'Not done after all' : 'Done'}
              </Button>
            ) : null}
            {state === 'waived' ? (
              <Button
                type="button"
                variant="link"
                className="px-0!"
                disabled={busy}
                aria-label={`Needed after all: ${step.title}`}
                onClick={() => send('waive', { waived: false })}
              >
                Needed after all
              </Button>
            ) : settled ? null : (
              <Button
                type="button"
                variant="link"
                className="px-0!"
                disabled={busy}
                aria-label={`Not needed from ${person.name}: ${step.title}`}
                onClick={() => {
                  const file = state === 'check' ? ' The document is deleted.' : ''
                  if (confirm(`Is this not needed from ${person.name}? They see that.${file}`)) {
                    send('waive', { waived: true })
                  }
                }}
              >
                Not needed from {person.name}
              </Button>
            )}
          </div>
        </>
      ) : null}
    </li>
  )
}

function StartWork({ person }: Props) {
  const { work, name } = person
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Work</h2>
      {work.type === 'started' ? (
        <p className="text-sm">
          <Link href={`/employer/work/${work.id}`} className="text-brand-700 underline">
            Works from {formatCalendarDate(work.startsOn)}
          </Link>
        </p>
      ) : work.type === 'start' ? (
        <>
          <p className="mb-3 text-sm text-slate-700">
            {person.ready
              ? `${name} is ready. Work starts when you start an engagement.`
              : `${name} is not ready. You can start the work anyway, for example when something is done on the first day.`}
          </p>
          <Link
            href={`/employer/work/new?application=${work.id}`}
            className="inline-block rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Start an engagement
          </Link>
        </>
      ) : work.type === 'not_hired' ? (
        <p className="text-sm text-slate-700">
          An engagement starts from an application in the stage "Hired".{' '}
          <Link href={`/employer/applications/${work.id}`} className="text-brand-700 underline">
            Open the application
          </Link>
        </p>
      ) : (
        <p className="text-sm text-slate-700">
          {name} came from the talent pool and has not applied, so no engagement can be started
          here. Invite them to apply to one of your adverts first.
        </p>
      )}
    </Card>
  )
}

/** One person with a place: every step, and what is for the team to do. */
export default function StartOfPerson(props: Props) {
  const { project, person, steps } = props
  return (
    <AppLayout title={`${person.name}: ${project.title}`} wide>
      <Link
        href={`/employer/projects/${project.id}/start`}
        className="text-sm break-words text-brand-700 hover:underline"
      >
        Before the start of {project.title}
      </Link>
      <h1 className="text-2xl font-semibold break-words">{person.name}</h1>
      <p className="mb-6 text-sm text-slate-600">
        {person.ready ? 'Ready. ' : ''}First day {formatCalendarDate(person.startsOn)}
        {person.application ? (
          <>
            {' · '}
            <Link
              href={`/employer/applications/${person.application}`}
              className="text-brand-700 underline"
            >
              Application
            </Link>
          </>
        ) : null}
      </p>
      {person.isMe ? (
        <div className="mb-6">
          <Alert kind="info">
            This is your own place. Somebody else in the company has to check it.
          </Alert>
        </div>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-0! lg:col-span-2">
          {steps.length ? (
            <ol className="divide-y divide-slate-100">
              {steps.map((step) => (
                <StepOfPerson key={`${step.id}-${step.document?.id ?? 0}`} {...props} step={step} />
              ))}
            </ol>
          ) : (
            <p className="p-5 text-sm text-slate-600">There is nothing on the list.</p>
          )}
        </Card>
        <aside>
          <StartWork {...props} />
        </aside>
      </div>
    </AppLayout>
  )
}
