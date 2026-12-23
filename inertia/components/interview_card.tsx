import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import { Button, Card } from '~/components/ui'
import { AnswerSignalsLine, SignalsForTeam } from '~/components/interview_signals'
import { AnswerPerson, type TeamPerson } from '~/components/adjustments'
import { formatCalendarDate } from '@domain/availability'
import { INTERVIEW_ENDS, type InterviewEnd, type InterviewStatus } from '@domain/interview'
import type { TeamSignals } from '@domain/interview_signals'

export type InterviewTopicAnswers = {
  title: string
  lookFor: string | null
  exchanges: Array<{
    question: string
    answer: string | null
    followUp: boolean
    signals?: TeamSignals
  }>
}

type Interview = {
  status: InterviewStatus
  endReason: InterviewEnd | null
  expired: boolean
  invitedAt: string
  invitedByItself: boolean
  expiresAt: string | null
  /** Days without a time, and no time that was used: see docs/adjustments.md. */
  startedOn: string | null
  finishedOn: string | null
  person: TeamPerson | null
  model: string | null
  answers: number
  topics: InterviewTopicAnswers[] | null
  records: boolean
}

export type Interviews = {
  offer: { available: boolean; paused: boolean; enabled: boolean; canInvite: boolean }
  interview: Interview | null
}

const date = (value: string) => new Date(value).toLocaleDateString()

function describe(interview: Interview): string {
  switch (interview.status) {
    case 'invited':
      return interview.expired
        ? `The invitation ran out on ${date(interview.expiresAt!)} without an answer.`
        : `Invited${interview.invitedByItself ? ' when they applied' : ''} on ${date(interview.invitedAt)}. Can start until ${date(interview.expiresAt!)}.`
    case 'active':
      return `Started on ${formatCalendarDate(interview.startedOn!)}. You can read the answers when it is over.`
    case 'finished':
      return `Finished on ${formatCalendarDate(interview.finishedOn!)}. ${INTERVIEW_ENDS[interview.endReason ?? 'complete']}`
    case 'person':
      return `Would rather talk to a person than take this interview (${formatCalendarDate(interview.person!.requestedOn)}).`
  }
}

/** The state of the interview and the button to invite, next to the application. */
export default function InterviewCard(props: {
  applicationId: number
  jobId: number
  name: string
  interviews: Interviews
}) {
  const { interview, offer } = props.interviews
  const [inviting, setInviting] = useState(false)
  if (!interview && !offer.available) return null

  const continues = interview?.status === 'finished'
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Written interview</h2>
      {interview ? (
        <>
          <p className="text-sm text-slate-700">{describe(interview)}</p>
          {interview.startedOn ? (
            <p className="mt-1 text-xs text-slate-500">
              {interview.answers} answers
              {interview.model ? `, asked by ${interview.model}` : ''}
            </p>
          ) : null}
          {interview.person ? (
            <AnswerPerson
              applicationId={props.applicationId}
              name={props.name}
              person={interview.person}
            />
          ) : null}
        </>
      ) : offer.enabled ? (
        <p className="text-sm text-slate-600">
          An AI model asks about your topics. Inviting does not move the application.
        </p>
      ) : (
        <p className="text-sm text-slate-600">
          An AI model can ask about topics you choose.{' '}
          <Link
            href={`/employer/jobs/${props.jobId}/interview`}
            className="text-brand-700 underline"
          >
            Set up the interview
          </Link>
        </p>
      )}
      {offer.canInvite && offer.paused ? (
        <p className="mt-2 text-sm text-slate-600">
          Your company's AI budget for this month is used up. You can invite {props.name} now; a new
          interview can start next month, or once there is more budget.
        </p>
      ) : null}
      {offer.canInvite ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          disabled={inviting}
          onClick={() => {
            const question = continues
              ? `Let ${props.name} continue the interview, with a new clock? They get an email.`
              : null
            if (question && !confirm(question)) return
            router.post(
              `/employer/applications/${props.applicationId}/interview`,
              {},
              {
                preserveScroll: true,
                onStart: () => setInviting(true),
                onFinish: () => setInviting(false),
              }
            )
          }}
        >
          {continues ? 'Let them continue' : interview ? 'Invite again' : 'Invite to interview'}
        </Button>
      ) : null}
    </Card>
  )
}

/**
 * Questions and answers by topic, once the interview is over. `shared` is for
 * a general interview, which other companies may be able to read as well.
 */
export function InterviewTranscript(props: {
  interview: {
    topics: InterviewTopicAnswers[] | null
    startedOn?: string | null
    records: boolean
  } | null
  title?: string
  shared?: boolean
}) {
  const { interview, title = 'Interview', shared = false } = props
  if (!interview?.topics || (!shared && !interview.startedOn)) return null
  return (
    <Card>
      <h2 className="mb-1 font-semibold">{title}</h2>
      <p className="mb-4 text-xs text-slate-500">
        The questions were written by an AI model.{' '}
        {shared
          ? 'You can read this because the candidate attached it.'
          : 'Only your company and the candidate can read this.'}
      </p>
      {interview.topics.some(({ exchanges }) => exchanges.some(({ answer }) => answer !== null)) ? (
        <SignalsForTeam records={interview.records} />
      ) : null}
      <div className="space-y-6">
        {interview.topics.map((topic, index) => (
          <section key={index}>
            <h3 className="text-sm font-semibold text-slate-900">
              {index + 1}. {topic.title}
            </h3>
            {topic.lookFor ? (
              <p className="text-xs text-slate-500">A good answer shows: {topic.lookFor}</p>
            ) : null}
            {topic.exchanges.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Not reached.</p>
            ) : (
              <dl className="mt-2 space-y-3 text-sm">
                {topic.exchanges.map((exchange, place) => (
                  <div key={place} className="border-l-2 border-slate-200 pl-3">
                    <dt className="whitespace-pre-line text-slate-600">
                      {exchange.followUp ? 'Follow-up: ' : ''}
                      {exchange.question}
                    </dt>
                    <dd className="mt-1 break-words whitespace-pre-line text-slate-900">
                      {exchange.answer ?? <em className="text-slate-500">No answer.</em>}
                    </dd>
                    <AnswerSignalsLine signals={exchange.signals} answer={exchange.answer} />
                  </div>
                ))}
              </dl>
            )}
          </section>
        ))}
      </div>
    </Card>
  )
}
