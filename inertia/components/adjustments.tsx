import { Link, router } from '@inertiajs/react'
import { useEffect, useRef, useState } from 'react'
import { Button, Card } from '~/components/ui'
import { useSecondsLeft } from '~/components/interview_question'
import { MORE_TIME, MORE_TIME_LABELS, timeFor, type MoreTime } from '@domain/adjustments'
import { clockText } from '@domain/interview'

/** What goes along with a start. */
export type ChosenTime = { moreTime: MoreTime; always: boolean }

/** What was chosen for every time is chosen already. */
export function useTimeChoice(standing: MoreTime | null) {
  return useState<ChosenTime>({
    moreTime: standing ?? 'none',
    always: standing !== null && standing !== 'none',
  })
}

/**
 * How much time somebody wants, before the start and next to its button. It
 * asks for no reason, and there is no field to give one.
 */
export function TimeChoice(props: {
  minutes: number
  value: ChosenTime
  onChange: (value: ChosenTime) => void
}) {
  const { minutes, value, onChange } = props
  return (
    <fieldset className="text-sm">
      <legend className="font-medium text-slate-700">How much time would you like?</legend>
      <p className="mt-1 mb-2 text-slate-600">
        Take what suits you. You do not have to say why, and only you know what you choose: no
        company, no AI model and no score is told.
      </p>
      <div className="space-y-2">
        {MORE_TIME.map((choice) => (
          <label key={choice} className="flex items-start gap-2">
            <input
              type="radio"
              name="moreTime"
              className="mt-0.5"
              value={choice}
              checked={value.moreTime === choice}
              onChange={() => onChange({ ...value, moreTime: choice })}
            />
            <span>
              {MORE_TIME_LABELS[choice]}: {timeFor(minutes, choice)} minutes
            </span>
          </label>
        ))}
      </div>
      <label className="mt-3 flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={value.always}
          onChange={(event) => onChange({ ...value, always: event.target.checked })}
        />
        <span>
          Use this every time, for all interviews, tests, exercises and cases. You can change it at
          every start and on your{' '}
          <Link href="/profile#time" className="text-brand-700 underline">
            profile
          </Link>
          .
        </span>
      </label>
    </fieldset>
  )
}

/** The choice for every time, on the profile. */
export function TimeChoiceCard({ standing }: { standing: MoreTime }) {
  const [choice, setChoice] = useState(standing)
  const [saving, setSaving] = useState(false)
  return (
    <Card className="mt-6">
      <h2 id="time" className="mb-1 text-lg font-semibold">
        Time for interviews and tests
      </h2>
      <p className="mb-3 text-sm text-slate-600">
        What you start interviews, skill tests and coding exercises with. You do not have to say
        why, and no company sees it. You can still choose differently at every start; one that is
        running keeps its time.
      </p>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          router.put(
            '/profile/time',
            { moreTime: choice },
            {
              preserveScroll: true,
              onStart: () => setSaving(true),
              onFinish: () => setSaving(false),
            }
          )
        }}
      >
        <fieldset className="space-y-2 text-sm">
          <legend className="sr-only">Time for interviews and tests</legend>
          {MORE_TIME.map((key) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="radio"
                name="standingTime"
                value={key}
                checked={choice === key}
                onChange={() => setChoice(key)}
              />
              {MORE_TIME_LABELS[key]}
            </label>
          ))}
        </fieldset>
        <Button variant="secondary" disabled={saving || choice === standing}>
          Save
        </Button>
      </form>
    </Card>
  )
}

/* ---------------------------------------------------------------- breaks */

export const minutesText = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return 'less than a minute'
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

/** Instead of the page, while somebody has a break from a test or an exercise. */
export function OnBreak(props: {
  what: string
  breakSecondsLeft: number
  secondsLeft: number
  onBack: (done: () => void) => void
}) {
  const left = useSecondsLeft(props.breakSecondsLeft)
  const [going, setGoing] = useState(false)
  const said = useRef(false)
  const over = left <= 0
  const back = () => {
    setGoing(true)
    props.onBack(() => setGoing(false))
  }
  // The clock goes on by itself then, so the page has to be there again.
  useEffect(() => {
    if (!over || said.current) return
    said.current = true
    back()
  }, [over])
  return (
    <Card>
      <h2 className="mb-1 font-semibold">You are on a break</h2>
      <p className="mb-4 text-sm text-slate-600">
        {props.what} is hidden, everything you did is saved, and your clock is stopped with{' '}
        {clockText(props.secondsLeft)} left. The clock goes on when you do, or by itself when no
        break is left.
      </p>
      <p className="mb-4 text-sm">
        <span role="timer">{clockText(left)} of break left</span>
        <span className="sr-only" role="status">
          {left <= 60 ? 'Less than a minute of break left.' : ''}
        </span>
      </p>
      <Button type="button" disabled={going} onClick={back}>
        Go on
      </Button>
    </Card>
  )
}

/* ------------------------------------------------------ a person instead */

export type TeamPerson = {
  requestedOn: string
  answer: 'talk' | 'contacted' | 'interview' | null
  open: boolean
}

/** On the team's card of the interview: what to do about somebody who would rather talk. */
export function AnswerPerson(props: { applicationId: number; name: string; person: TeamPerson }) {
  const { applicationId, name, person } = props
  const [sending, setSending] = useState(false)
  if (!person.open) return null
  const answer = (value: 'contacted' | 'interview') =>
    router.post(
      `/employer/applications/${applicationId}/person`,
      { answer: value },
      {
        preserveScroll: true,
        onStart: () => setSending(true),
        onFinish: () => setSending(false),
      }
    )
  const waiting = person.answer === null
  return (
    <div className="mt-3 space-y-3 text-sm">
      <p className="text-slate-600">
        {person.answer === 'talk'
          ? 'You offered times for a talk, see "Talk with a person".'
          : person.answer === 'contacted'
            ? `You said that you are in touch with ${name}.`
            : `${name} waits for an answer. This says nothing about how well they fit.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {waiting ? (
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
            const question = `Ask ${name} to take the interview after all? They get an email.`
            if (confirm(question)) answer('interview')
          }}
        >
          Ask for the interview after all
        </Button>
      </div>
    </div>
  )
}

export type OwnPerson = {
  answer: 'talk' | 'contacted' | 'interview' | null
  talkId: number | null
  canTakeBack: boolean
}

/** For the candidate: whether the company has answered, and the way back. */
export function PersonWish(props: { interviewId: number; company: string; person: OwnPerson }) {
  const { interviewId, company, person } = props
  const [going, setGoing] = useState(false)
  return (
    <Card>
      <h2 className="mb-1 font-semibold">You asked to talk to a person</h2>
      <p className="text-sm text-slate-700">
        {person.answer === 'talk'
          ? `The team of ${company} has answered and offered you a talk.`
          : person.answer === 'contacted'
            ? `The team of ${company} has answered: it says that it is in touch with you directly.`
            : `The team of ${company} knows and has not answered yet. If it takes long, we remind them once. You will get an email.`}{' '}
        Nothing else about your application has changed.
      </p>
      {person.talkId ? (
        <Link
          href={`/talks/${person.talkId}`}
          className="mt-3 inline-block text-sm font-medium text-brand-700 underline"
        >
          Open the talk
        </Link>
      ) : null}
      {person.canTakeBack ? (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <p className="mb-3 text-sm text-slate-600">
            Your invitation does not run out while you wait. If you have changed your mind, you can
            take the interview after all.
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={going}
            onClick={() =>
              router.post(
                `/interviews/${interviewId}/take-back`,
                {},
                { onStart: () => setGoing(true), onFinish: () => setGoing(false) }
              )
            }
          >
            Take the interview after all
          </Button>
        </div>
      ) : null}
    </Card>
  )
}
