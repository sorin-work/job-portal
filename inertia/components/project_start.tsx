import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import { Alert, Button, Card, cx } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import {
  MY_STEP_LABELS,
  TEAM_STEP_LABELS,
  isWithPerson,
  type StepKind,
  type StepState,
  type TickedBy,
} from '@domain/project_start'

/** What is done before the start of a project, on more than one page. */

export type StepLine = {
  id: number
  kind: StepKind
  title: string
  tickedBy: TickedBy | null
  test: string | null
}

export type SignedLine = { id: number; title: string; version: number; signedAt: string }

/** The colours of the badge that other pages use for the same meaning. */
const COLOURS: Record<StepState, string> = {
  done: 'accepted',
  waived: 'ended',
  todo: 'draft',
  again: 'pending',
  refused: 'returned',
  check: 'submitted',
  company: 'pending',
}

export function StepBadge(props: { state: StepState; mine?: boolean }) {
  const labels = props.mine ? MY_STEP_LABELS : TEAM_STEP_LABELS
  return <StatusBadge status={COLOURS[props.state]} label={labels[props.state]} />
}

/** One sign per state, for a table of forty people. Never the colour alone. */
export const STEP_MARKS: Record<StepState, { sign: string; className: string }> = {
  done: { sign: '✓', className: 'text-green-700' },
  waived: { sign: '–', className: 'text-slate-500' },
  todo: { sign: '○', className: 'text-slate-500' },
  again: { sign: '↻', className: 'text-slate-600' },
  refused: { sign: '✕', className: 'text-red-700' },
  check: { sign: '!', className: 'rounded bg-amber-100 px-1.5 font-semibold text-amber-900' },
  company: { sign: '□', className: 'text-amber-800' },
}

export function StepMark({ state, step }: { state: StepState; step: string }) {
  const { sign, className } = STEP_MARKS[state]
  const label = `${step}: ${TEAM_STEP_LABELS[state]}`
  return (
    <span title={label} className={cx('inline-block', className)}>
      <span aria-hidden="true">{sign}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

/* ------------------------------------------------------------- for the team */

export type StartSummary = { steps: number; placed: number; ready: number; waiting: number }

/** On the page of the project. */
export function StartCard(props: { projectId: number; start: StartSummary }) {
  const { steps, placed, ready, waiting } = props.start
  const url = `/employer/projects/${props.projectId}/start`
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Before the start</h2>
      <p className="mb-3 text-sm text-slate-700">
        {!steps
          ? 'A list for everybody with a place: something to read, to sign, a skill test, a document to hand in. There is none yet.'
          : placed
            ? `${ready} of ${placed} ready. ${steps} ${steps === 1 ? 'step' : 'steps'} on the list.`
            : `${steps} ${steps === 1 ? 'step' : 'steps'} on the list. Whoever gets a place sees them at once.`}
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
        <Link href={url} className="text-brand-700 underline">
          {steps ? 'See who is where' : 'Make a list'}
        </Link>
        {waiting ? (
          <Link href={`${url}?show=waiting`} className="text-brand-700 underline">
            {waiting === 1 ? 'One person waits for you' : `${waiting} people wait for you`}
          </Link>
        ) : null}
      </div>
    </Card>
  )
}

export type OpenBefore = { projectId: number; personId: number; title: string; open: string[] }

/** On the form that starts an engagement. It warns, and the person decides. */
export function OpenBeforeStart(props: { name: string; projects: OpenBefore[] }) {
  if (!props.projects.length) return null
  return (
    <div className="mb-6">
      <Alert kind="info">
        {props.projects.map((project) => (
          <p key={project.personId} className="break-words">
            {props.name} is not ready for{' '}
            <Link
              href={`/employer/projects/${project.projectId}/start/people/${project.personId}`}
              className="underline"
            >
              {project.title}
            </Link>{' '}
            yet. Still open: {project.open.join(', ')}.
          </p>
        ))}
        <p className="mt-1">You can start anyway. The list stays as it is.</p>
      </Alert>
    </div>
  )
}

export type Work =
  | { type: 'started'; id: number; startsOn: string }
  | { type: 'start'; id: number }
  | { type: 'not_hired'; id: number }
  | { type: 'no_application' }

/* ----------------------------------------------------------- for the person */

type MyTest = {
  id: number
  offered: boolean
  running: boolean
  passed: boolean
  startFrom: string | null
}

export type MyStart = {
  placeId: number
  company: string
  list: {
    ready: boolean
    settled: number
    waitsForCompany: boolean
    onHold: string | null
    steps: Array<StepLine & { state: StepState; note: string | null; myTest: MyTest | null }>
  } | null
  signed: SignedLine[]
}

type MyStep = NonNullable<MyStart['list']>['steps'][number]

/** What only they read about a test. The company sees "Not done yet" or "Done". */
function aboutTest({ myTest: test, test: name }: MyStep, company: string) {
  if (!test) return null
  if (test.passed) {
    return `You have passed the test ${name}. ${company} does not know that yet: it counts here as soon as you choose to show the result to companies.`
  }
  if (test.running) return `You have started the test ${name}. The clock is running.`
  if (!test.offered) {
    return `The test ${name} is not offered at the moment. Please tell ${company}, which can take it off your list.`
  }
  if (test.startFrom) {
    return `You can take the test ${name} from ${new Date(test.startFrom).toLocaleDateString()} on. Until then ${company} sees "Not done yet" and not why. If that is too late, talk to them.`
  }
  return `The skill test ${name} on this site. Only you see how it went. ${company} sees that it is done once you have passed and chosen to show the result.`
}

const TEXT_ACTIONS: Record<'read' | 'sign' | 'document', [open: string, settled: string]> = {
  read: ['Read it', 'Read it again'],
  sign: ['Read and sign', 'See it'],
  document: ['Hand it in', 'See it'],
}

function StepAction(props: { step: MyStep; placeId: number; onHold: boolean }) {
  const { step, placeId, onHold } = props
  const [busy, setBusy] = useState(false)
  if (step.state === 'waived') return null
  const link = 'text-sm font-medium text-brand-700 underline'
  if (step.kind === 'test') {
    const { myTest: test } = step
    if (step.state === 'done' || !test) return null
    const canGo = test.passed || test.running || (test.offered && !test.startFrom)
    return canGo ? (
      <Link href={`/skill-tests/${test.id}`} className={link}>
        {test.passed ? 'Show the result' : test.running ? 'Go on' : 'To the test'}
      </Link>
    ) : null
  }
  if (step.kind === 'todo') {
    if (step.tickedBy === 'company' || onHold) return null
    const done = step.state === 'done'
    return (
      <Button
        type="button"
        variant={done ? 'link' : 'secondary'}
        disabled={busy}
        aria-label={`${done ? 'Not done after all' : 'Done'}: ${step.title}`}
        onClick={() =>
          router.post(
            `/project-places/${placeId}/steps/${step.id}/tick`,
            { done: !done },
            {
              preserveScroll: true,
              onStart: () => setBusy(true),
              onFinish: () => setBusy(false),
            }
          )
        }
      >
        {done ? 'Not done after all' : 'I have done this'}
      </Button>
    )
  }
  const [open, settled] = TEXT_ACTIONS[step.kind]
  return (
    <Link
      href={`/project-places/${placeId}/steps/${step.id}`}
      className={link}
      aria-label={`${isWithPerson(step.state) ? open : settled}: ${step.title}`}
    >
      {isWithPerson(step.state) ? open : settled}
    </Link>
  )
}

/** On the page of somebody's place. */
export function StartList({ start }: { start: MyStart }) {
  const { list, signed, placeId, company } = start
  return (
    <Card>
      {list ? (
        <>
          <h2 className="mb-1 font-semibold">Before you start</h2>
          <p className="mb-4 text-sm text-slate-700">
            {list.ready
              ? `Everything is done. ${company} sees that you are ready and gets in touch with you about the start.`
              : list.waitsForCompany
                ? `Your part is done. ${company} has to do the rest.`
                : `${list.settled} of ${list.steps.length} done, in any order. ${company} sees what is done and what is not.`}
          </p>
          {list.onHold ? (
            <div className="mb-4">
              <Alert kind="info">{list.onHold}</Alert>
            </div>
          ) : null}
          <ol className="divide-y divide-slate-100 border-y border-slate-100">
            {list.steps.map((step) => {
              const about =
                step.state === 'done' || step.state === 'waived'
                  ? null
                  : (aboutTest(step, company) ?? step.note)
              return (
                <li key={step.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="font-medium break-words">{step.title}</p>
                    {step.note && step.kind === 'test' && about ? (
                      <p className="text-sm break-words whitespace-pre-line text-slate-600">
                        {step.note}
                      </p>
                    ) : null}
                    {about ? (
                      <p className="text-sm break-words whitespace-pre-line text-slate-600">
                        {about}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <StepBadge state={step.state} mine />
                    <StepAction step={step} placeId={placeId} onHold={list.onHold !== null} />
                  </div>
                </li>
              )
            })}
          </ol>
        </>
      ) : null}
      {signed.length ? (
        <div className={cx(list && 'mt-5')}>
          <h2 className="mb-1 font-semibold">What you signed</h2>
          <ul className="space-y-1 text-sm">
            {signed.map((one) => (
              <li key={one.id} className="break-words">
                <Link
                  href={`/project-places/${placeId}/agreements/${one.id}`}
                  className="text-brand-700 underline"
                >
                  {one.title}
                </Link>{' '}
                <span className="text-slate-600">
                  (version {one.version}) on {new Date(one.signedAt).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">
            It stays with {company} when you leave the project or delete your account, because both
            of you may have to show it. Print it if you want to keep it.
          </p>
        </div>
      ) : null}
    </Card>
  )
}
