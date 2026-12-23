import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import { Button, Card } from '~/components/ui'
import { formatCalendarDate } from '@domain/availability'
import { CASE_ENDS, type CaseEnd, type CaseStatus, type WayAnswer } from '@domain/written_case'

export type CaseState = {
  offer: { enabled: boolean; canInvite: boolean }
  attempt: {
    status: CaseStatus
    endReason: CaseEnd | null
    expired: boolean
    /** Days without a time, and no time that was used: see docs/adjustments.md. */
    invitedOn: string
    expiresOn: string | null
    startedOn: string | null
    finishedOn: string | null
    declinedOn: string | null
    readable: boolean
    way: { answer: WayAnswer | 'talk' | null; open: boolean } | null
  } | null
}

type Attempt = NonNullable<CaseState['attempt']>

export function describeCase(attempt: Attempt): string {
  switch (attempt.status) {
    case 'invited':
      return attempt.expired
        ? `The invitation ran out on ${formatCalendarDate(attempt.expiresOn!)} without an answer.`
        : `Sent on ${formatCalendarDate(attempt.invitedOn)}. Can start until ${formatCalendarDate(attempt.expiresOn!)}.`
    case 'active':
      return `Started on ${formatCalendarDate(attempt.startedOn!)}. You can read the answer when it is over.`
    case 'finished':
      return `Finished on ${formatCalendarDate(attempt.finishedOn!)}. ${CASE_ENDS[attempt.endReason ?? 'handed_in']}`
    case 'declined':
      return `Would rather show their work in another way (${formatCalendarDate(attempt.declinedOn!)}).`
  }
}

/** The answer of the team to somebody who would rather do something else. */
function AnswerWay(props: {
  applicationId: number
  name: string
  way: NonNullable<Attempt['way']>
}) {
  const { applicationId, name, way } = props
  const [sending, setSending] = useState(false)
  if (!way.open) return null
  const answer = (value: WayAnswer) =>
    router.post(
      `/employer/applications/${applicationId}/case/way`,
      { answer: value },
      {
        preserveScroll: true,
        onStart: () => setSending(true),
        onFinish: () => setSending(false),
      }
    )
  return (
    <div className="mt-3 space-y-3 text-sm">
      <p className="text-slate-600">
        {way.answer === 'talk'
          ? 'There is a talk with them, see "Talk with a person".'
          : way.answer === 'contacted'
            ? `You said that you are in touch with ${name}.`
            : `${name} waits for an answer. This says nothing about how well they fit.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {way.answer === null ? (
          <>
            <Link
              href={`/employer/applications/${applicationId}/talk`}
              className="font-medium text-brand-700 underline"
            >
              Offer times for a talk
            </Link>
            <Button
              type="button"
              variant="secondary"
              disabled={sending}
              onClick={() => answer('contacted')}
            >
              We are in touch already
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          variant="link"
          disabled={sending}
          onClick={() => {
            if (confirm(`Ask ${name} to do the case after all? They get an email.`)) answer('case')
          }}
        >
          Ask for the case after all
        </Button>
      </div>
    </div>
  )
}

/** The state of the case and the button to send it, next to the application. */
export default function CaseCard(props: {
  applicationId: number
  jobId: number
  name: string
  state: CaseState
}) {
  const { applicationId, jobId, name } = props
  const { attempt, offer } = props.state
  const [sending, setSending] = useState(false)
  const continues = attempt?.status === 'finished'

  return (
    <Card>
      <h2 className="mb-2 font-semibold">Case to work through</h2>
      {attempt ? (
        <>
          <p className="text-sm text-slate-700">{describeCase(attempt)}</p>
          {attempt.readable ? (
            <p className="mt-2 text-sm">
              <Link
                href={`/employer/applications/${applicationId}/case`}
                className="font-medium text-brand-700 underline"
              >
                Read the answer
              </Link>
            </p>
          ) : null}
          {attempt.way ? (
            <AnswerWay applicationId={applicationId} name={name} way={attempt.way} />
          ) : null}
        </>
      ) : offer.enabled ? (
        <p className="text-sm text-slate-600">
          They read a task of yours and answer it in writing or with a PDF. Sending it does not move
          the application.
        </p>
      ) : (
        <p className="text-sm text-slate-600">
          Applicants can work through a short case from your daily work.{' '}
          <Link href={`/employer/jobs/${jobId}/case`} className="text-brand-700 underline">
            Set up the case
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
            const question = `Let ${name} continue the case, with a new clock? They get an email.`
            if (continues && !confirm(question)) return
            router.post(
              `/employer/applications/${applicationId}/case`,
              {},
              {
                preserveScroll: true,
                onStart: () => setSending(true),
                onFinish: () => setSending(false),
              }
            )
          }}
        >
          {continues ? 'Let them continue' : attempt ? 'Send it again' : 'Send the case'}
        </Button>
      ) : null}
    </Card>
  )
}

export type CaseLink = {
  id: number
  status: CaseStatus
  expired: boolean
  expiresAt: string
  answered: boolean
} | null

/** The same for the candidate, on the page of their application. */
export function CaseNote({ link, closed }: { link: CaseLink; closed: boolean }) {
  if (!link) return null
  const { id, status, expired, expiresAt, answered } = link
  const open = !closed && !expired && (status === 'invited' || status === 'active')
  const until = new Date(expiresAt).toLocaleDateString()
  const text = {
    invited: expired
      ? 'The invitation to the case has run out.'
      : `The company sent you a case to work through. You can do it at any hour until ${until}.`,
    active: 'You have started the case. Your clock may be running.',
    finished: 'You have done the case.',
    declined: `You would rather show your work in another way than with the case.${
      answered ? ' The company has answered.' : ''
    }`,
  }[status]
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Case to work through</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link href={`/cases/${id}`} className="text-sm font-medium text-brand-700 underline">
        {open ? 'Open the case' : 'See the case'}
      </Link>
    </Card>
  )
}

/** For the form of an advert. */
export function CaseSetup({ jobId }: { jobId?: number }) {
  if (!jobId) return null
  return (
    <Card>
      <h2 className="mb-1 text-sm font-semibold text-slate-700">Case to work through</h2>
      <p className="text-sm text-slate-600">
        A short case from your daily work, with documents to read, answered in writing or with a
        PDF. For work that is not programming.{' '}
        <Link href={`/employer/jobs/${jobId}/case`} className="text-brand-700 underline">
          Set up the case
        </Link>
      </p>
    </Card>
  )
}

/** For the line of links above the applicants. */
export function CaseSetupLink({ jobId }: { jobId: number }) {
  return (
    <>
      ·{' '}
      <Link href={`/employer/jobs/${jobId}/case`} className="text-brand-700 hover:underline">
        Case
      </Link>{' '}
    </>
  )
}
