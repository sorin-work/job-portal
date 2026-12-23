import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import { Button, Card } from '~/components/ui'
import { formatCalendarDate } from '@domain/availability'
import { ATTEMPT_ENDS, type AttemptEnd, type AttemptStatus, type RunStatus } from '@domain/coding'

type Count = { passed: number; total: number } | null

export type ExerciseState = {
  offer: { available: boolean; enabled: boolean; canInvite: boolean }
  attempt: {
    status: AttemptStatus
    endReason: AttemptEnd | null
    expired: boolean
    invitedAt: string
    expiresAt: string | null
    /** Days without a time, and no time that was used: see docs/adjustments.md. */
    startedOn: string | null
    finishedOn: string | null
    declinedOn: string | null
    readable: boolean
    final: { status: RunStatus; visible: Count; hidden: Count } | null
  } | null
}

type Attempt = NonNullable<ExerciseState['attempt']>

const date = (value: string) => new Date(value).toLocaleDateString()

export function describeAttempt(attempt: Attempt): string {
  switch (attempt.status) {
    case 'invited':
      return attempt.expired
        ? `The invitation ran out on ${date(attempt.expiresAt!)} without an answer.`
        : `Sent on ${date(attempt.invitedAt)}. Can start until ${date(attempt.expiresAt!)}.`
    case 'active':
      return `Started on ${formatCalendarDate(attempt.startedOn!)}. You can read the code when it is over.`
    case 'finished':
      return `Finished on ${formatCalendarDate(attempt.finishedOn!)}. ${ATTEMPT_ENDS[attempt.endReason ?? 'handed_in']}`
    case 'declined':
      return `Would rather show their work in another way (${formatCalendarDate(attempt.declinedOn!)}). Please get in touch with them.`
  }
}

export function describeResults(final: Attempt['final']): string {
  if (!final) return 'There was no code to test.'
  if (final.status === 'failed') {
    return 'The tests could not be run: the runner failed on this code several times. Please read the code.'
  }
  if (final.status !== 'done') {
    return 'The tests have not been run yet. That happens by itself as soon as the runner answers.'
  }
  const { visible, hidden } = final
  const parts = [
    visible ? `${visible.passed} of ${visible.total} example tests passed` : null,
    hidden?.total ? `${hidden.passed} of ${hidden.total} hidden tests passed` : null,
  ].filter(Boolean)
  return `${parts.join(', ')}.`
}

/** The state of the exercise and the button to send it, next to the application. */
export default function ExerciseCard(props: {
  applicationId: number
  jobId: number
  name: string
  exercise: ExerciseState
}) {
  const { attempt, offer } = props.exercise
  const [sending, setSending] = useState(false)
  if (!attempt && !offer.available) return null

  const continues = attempt?.status === 'finished'
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Coding exercise</h2>
      {attempt ? (
        <>
          <p className="text-sm text-slate-700">{describeAttempt(attempt)}</p>
          {attempt.readable ? (
            <>
              <p className="mt-1 text-sm text-slate-700">{describeResults(attempt.final)}</p>
              <p className="mt-2 text-sm">
                <Link
                  href={`/employer/applications/${props.applicationId}/exercise`}
                  className="font-medium text-brand-700 underline"
                >
                  Read the code
                </Link>
              </p>
            </>
          ) : null}
        </>
      ) : offer.enabled ? (
        <p className="text-sm text-slate-600">
          They write and run code in the browser. Sending it does not move the application.
        </p>
      ) : (
        <p className="text-sm text-slate-600">
          Applicants can write and run code for a small task of yours.{' '}
          <Link
            href={`/employer/jobs/${props.jobId}/exercise`}
            className="text-brand-700 underline"
          >
            Set up the exercise
          </Link>
        </p>
      )}
      {offer.canInvite ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          disabled={sending}
          onClick={() => {
            if (
              continues &&
              !confirm(
                `Let ${props.name} continue the exercise, with a new clock? They get an email.`
              )
            ) {
              return
            }
            router.post(
              `/employer/applications/${props.applicationId}/exercise`,
              {},
              {
                preserveScroll: true,
                onStart: () => setSending(true),
                onFinish: () => setSending(false),
              }
            )
          }}
        >
          {continues ? 'Let them continue' : attempt ? 'Send it again' : 'Send the exercise'}
        </Button>
      ) : null}
    </Card>
  )
}

export type ExerciseLink = {
  id: number
  status: AttemptStatus
  expired: boolean
  expiresAt: string
} | null

/** The same for the candidate, on the page of their application. */
export function ExerciseNote({ exercise, closed }: { exercise: ExerciseLink; closed: boolean }) {
  if (!exercise) return null
  const { id, status, expired, expiresAt } = exercise
  const open = !closed && !expired && (status === 'invited' || status === 'active')
  const text = {
    invited: expired
      ? 'The invitation to the coding exercise has run out.'
      : `The company sent you a coding exercise. You can do it at any hour until ${date(expiresAt)}.`,
    active: 'You have started the coding exercise. Your clock may be running.',
    finished: 'You have done the coding exercise.',
    declined: 'You would rather show your work in another way than with the coding exercise.',
  }[status]
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Coding exercise</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link href={`/exercises/${id}`} className="text-sm font-medium text-brand-700 underline">
        {open ? 'Open the exercise' : 'See the exercise'}
      </Link>
    </Card>
  )
}

/** For the form of an advert. */
export function ExerciseSetup({ jobId, available }: { jobId?: number; available?: boolean }) {
  if (!jobId || !available) return null
  return (
    <Card>
      <h2 className="mb-1 text-sm font-semibold text-slate-700">Coding exercise</h2>
      <p className="text-sm text-slate-600">
        Applicants can write and run code for a small task of yours, with tests.{' '}
        <Link href={`/employer/jobs/${jobId}/exercise`} className="text-brand-700 underline">
          Set up the exercise
        </Link>
      </p>
    </Card>
  )
}

/** For the line of links above the applicants. */
export function ExerciseSetupLink({ jobId, available }: { jobId: number; available: boolean }) {
  if (!available) return null
  return (
    <>
      ·{' '}
      <Link href={`/employer/jobs/${jobId}/exercise`} className="text-brand-700 hover:underline">
        Coding exercise
      </Link>{' '}
    </>
  )
}
