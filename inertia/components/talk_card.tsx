import { Link } from '@inertiajs/react'
import { deviceZone } from '~/components/time_zone'
import { Card } from '~/components/ui'
import { formatWhen } from '@domain/local_time'
import { listNames, type TalkState } from '@domain/talk'

/** A time as the server sends it. */
export type Span = { id: number; from: string; to: string }

export function whenOf(span: { from: string; to: string }, zone: string) {
  return formatWhen(new Date(span.from), new Date(span.to), zone)
}

/** In the candidate's list of applications. */
export function TalkLink({ talk }: { talk: { id: number; booked: boolean } | null }) {
  if (!talk) return null
  return (
    <Link href={`/talks/${talk.id}`} className="block text-sm font-medium text-brand-700 underline">
      {talk.booked ? 'You have a talk with the company' : 'The company would like to talk to you'}
    </Link>
  )
}

export type TalkSummary = { id: number; state: TalkState; booked: Span | null } | null

/** On the candidate's page of an application. */
export function TalkNote({ talk }: { talk: TalkSummary }) {
  if (!talk) return null
  const text = {
    open: 'The company would like to talk to you and offers you times to choose from.',
    booked: talk.booked ? whenOf(talk.booked, deviceZone()) : '',
    over: 'You had a talk with the company.',
    cancelled: 'The talk with the company is cancelled.',
  }[talk.state]
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Talk with a person</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link href={`/talks/${talk.id}`} className="text-sm font-medium text-brand-700 underline">
        {
          {
            open: 'Pick a time',
            booked: 'See, move or cancel the talk',
            over: 'See the talk',
            cancelled: 'See the talk',
          }[talk.state]
        }
      </Link>
    </Card>
  )
}

export type ApplicantTalk = {
  active: boolean
  talk: {
    state: TalkState
    booked: Span | null
    people: string[]
    free: number
    asked: boolean
  } | null
}

/** On the team's page of an applicant. */
export default function TalkCard(props: { applicationId: number; talk: ApplicantTalk }) {
  const { active, talk } = props.talk
  if (!talk && !active) return null

  let text = 'Offer a few times for a talk, and let the applicant pick one.'
  if (talk?.state === 'open') {
    if (talk.asked) text = 'None of the times suits the applicant. Please offer others.'
    else if (!talk.free) text = 'No time is left to choose from. Please offer others.'
    else text = `${talk.free} ${talk.free === 1 ? 'time is' : 'times are'} on offer.`
  } else if (talk?.booked) {
    const when = whenOf(talk.booked, deviceZone())
    if (talk.state === 'booked') text = `${when}, with ${listNames(talk.people)}.`
    if (talk.state === 'over') text = `The talk was on ${when}.`
    if (talk.state === 'cancelled') text = `Cancelled. It was booked for ${when}.`
  } else if (talk) text = 'The offer of a talk was cancelled.'

  return (
    <Card>
      <h2 className="mb-2 font-semibold">Talk with a person</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link
        href={`/employer/applications/${props.applicationId}/talk`}
        className="text-sm font-medium text-brand-700 underline"
      >
        {!talk
          ? 'Offer times'
          : active && (talk.state === 'over' || talk.state === 'cancelled')
            ? 'Offer another talk'
            : 'See the talk'}
      </Link>
    </Card>
  )
}
