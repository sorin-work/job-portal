import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import { Button, Card, Field, TextArea } from '~/components/ui'
import { ASK_WITHIN_DAYS, LOOK_AGAIN_TEXT, type LookAgainState } from '@domain/look_again'
import { INCLUDES_WHAT_WAS_WRITTEN } from '@domain/data_export'

const time = (value: string) => new Date(value).toLocaleString()

export type JudgementLink = {
  interviewId: number
  asked: LookAgainState | null
  askUntil: string | null
} | null

/** On the candidate's page of an application, once there is something they may read. */
export function JudgementNote({ judgement }: { judgement: JudgementLink }) {
  if (!judgement) return null
  const { interviewId, asked, askUntil } = judgement
  const text = asked
    ? {
        open: 'You asked a person to look at it again. The company has not answered yet.',
        late: 'You asked a person to look at it again. The company has not answered in time.',
        answered: 'You asked a person to look at it again, and there is an answer.',
        ended: 'You asked a person to look at it again, and withdrew before there was an answer.',
      }[asked]
    : `You can read how each topic was judged${askUntil ? `, and until ${new Date(askUntil).toLocaleDateString()} you can ask a person to look again` : ''}.`
  return (
    <Card>
      <h2 className="mb-2 font-semibold">How your interview was judged</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link
        href={`/interviews/${interviewId}/judgement`}
        className="text-sm font-medium text-brand-700 underline"
      >
        {asked === 'answered' ? 'Read the answer' : 'Read it'}
      </Link>
    </Card>
  )
}

export type TeamLookAgain = {
  shown: { because: 'released' | 'over'; at: string | null; by: string | null } | null
  canRelease: boolean
  request: {
    state: LookAgainState
    reason: string
    askedAt: string
    dueAt: string
    judges: string[]
    youJudged: boolean
    answer: { text: string; changed: boolean; at: string; by: string; byJudge: boolean } | null
  } | null
} | null

type TeamProps = { applicationId: number; name: string; lookAgain: TeamLookAgain }

const WHAT_THEY_READ = `On that page, for each topic: the words that stand for the score that counts, whether a person changed it, and the quotes. Not the number, the reasons, your notes and ratings, or any name.${
  INCLUDES_WHAT_WAS_WRITTEN
    ? ' From then on the numbers and reasons are in the file when they download their data, without names.'
    : ''
}`

function Release({ applicationId, name }: { applicationId: number; name: string }) {
  const [sending, setSending] = useState(false)
  return (
    <>
      <p className="mt-2 text-sm text-slate-700">
        {name} does not know that there is a scorecard. After a decision they can read how the
        interview was judged, and for {ASK_WITHIN_DAYS} days ask that a person looks again. You can
        let them read it now. That cannot be taken back, and no AI model scores the interview again
        after it.
      </p>
      <Button
        type="button"
        variant="secondary"
        className="mt-3"
        disabled={sending}
        onClick={() => {
          if (!confirm(`Let ${name} read how the interview was judged? They get an email.`)) return
          router.post(
            `/employer/applications/${applicationId}/scorecard/release`,
            {},
            {
              preserveScroll: true,
              onStart: () => setSending(true),
              onFinish: () => setSending(false),
            }
          )
        }}
      >
        Let the candidate read it
      </Button>
    </>
  )
}

function shownText(shown: NonNullable<NonNullable<TeamLookAgain>['shown']>, name: string) {
  const since = shown.at ? ` since ${time(shown.at)}` : ''
  if (shown.because === 'over') {
    return `${name} can read how the interview was judged${since}, because the application is over.`
  }
  return `${name} can read how the interview was judged${since}${shown.by ? `. ${shown.by} let them` : ''}.`
}

/**
 * Above the scorecard: whether the candidate can read it, and their request.
 * The form for the answer comes after the transcript, see LookAgainAnswer.
 */
export function LookAgainCard({ applicationId, name, lookAgain }: TeamProps) {
  if (!lookAgain) return null
  const { shown, canRelease, request } = lookAgain
  if (!shown && !canRelease && !request) return null
  const waiting = request?.state === 'open' || request?.state === 'late'
  return (
    <div id="look-again" className="scroll-mt-4">
      <Card>
        <h2 className="mb-1 font-semibold">
          {request ? 'The candidate asks a person to look again' : 'What the candidate reads'}
        </h2>
        {request ? (
          <>
            <p className="text-xs text-slate-500">Asked on {time(request.askedAt)}</p>
            <p className="mt-2 rounded-md bg-slate-50 p-3 text-sm break-words whitespace-pre-line text-slate-800">
              {request.reason}
            </p>
            {waiting ? (
              <div className="mt-3 space-y-2 text-sm text-slate-700">
                <p
                  className={request.state === 'late' ? 'font-medium text-red-700' : 'font-medium'}
                >
                  {request.state === 'late'
                    ? `The answer was due on ${time(request.dueAt)}. The candidate can see that there is none. You can still answer.`
                    : `Please answer by ${time(request.dueAt)}.`}
                </p>
                <p>
                  Read the reason and the answers in the interview below. If you see a topic
                  differently, correct its score first. The form for the answer comes after the
                  interview.{' '}
                  <a href="#look-again-answer" className="text-brand-700 underline">
                    Go to the form
                  </a>
                </p>
                <Judges request={request} />
              </div>
            ) : null}
            {request.state === 'ended' ? (
              <p className="mt-3 text-sm text-slate-700">
                The candidate has withdrawn since, so no answer is needed.
              </p>
            ) : null}
            {request.answer ? (
              <div className="mt-3 border-t border-slate-200 pt-3 text-sm text-slate-800">
                <h3 className="font-semibold">
                  Your answer: {request.answer.changed ? 'something changed' : 'nothing changed'}
                </h3>
                <p className="mt-1 break-words whitespace-pre-line">{request.answer.text}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {request.answer.by}, {time(request.answer.at)}
                  {request.answer.byJudge
                    ? '. Had corrected a score or made the decision before the request.'
                    : ''}
                </p>
              </div>
            ) : null}
          </>
        ) : null}
        {shown ? <p className="mt-2 text-sm text-slate-700">{shownText(shown, name)}</p> : null}
        {canRelease ? <Release applicationId={applicationId} name={name} /> : null}
        <p className="mt-2 text-xs text-slate-500">{WHAT_THEY_READ}</p>
      </Card>
    </div>
  )
}

/** Who should rather not answer, as far as the app can tell. */
function Judges({ request }: { request: NonNullable<NonNullable<TeamLookAgain>['request']> }) {
  const { judges, youJudged } = request
  const who = [...(youJudged ? ['you'] : []), ...judges]
  return (
    <p>
      Best answered by somebody who had no part in it so far.{' '}
      {who.length
        ? `A score was corrected or the decision made by: ${who.join(', ')}.`
        : 'Nobody who still works here had corrected a score or made a decision.'}{' '}
      Who else had a say we cannot tell.
    </p>
  )
}

/** After the transcript, so that whoever answers has it in front of them first. */
export function LookAgainAnswer({ applicationId, name, lookAgain }: TeamProps) {
  const request = lookAgain?.request
  const form = useForm<{ changed: '' | 'yes' | 'no'; answer: string; read: boolean }>({
    changed: '',
    answer: '',
    read: false,
  })
  if (!request || (request.state !== 'open' && request.state !== 'late')) return null

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform(({ changed, ...data }) => ({ ...data, changed: changed === 'yes' }))
    form.post(`/employer/applications/${applicationId}/look-again`, { preserveScroll: true })
  }

  const { data, setData, errors, processing } = form
  return (
    <div id="look-again-answer" className="scroll-mt-4">
      <Card>
        <h2 className="mb-1 font-semibold">Answer the request to look again</h2>
        <p className="mb-4 text-sm text-slate-600">
          {name} reads this as you write it, without your name. It does not move the application: if
          you come to another decision, move it as well.
        </p>
        {request.youJudged ? (
          <p className="mb-4 text-sm text-amber-700">
            You corrected a score here or made the decision. If a colleague can look at it instead,
            let them. If you answer, the candidate reads that this was so.
          </p>
        ) : null}
        <form onSubmit={submit} className="space-y-4">
          <fieldset className="text-sm">
            <legend className="mb-1 font-medium text-slate-700">Did a score change?</legend>
            {(
              [
                ['yes', 'Yes, I corrected at least one above'],
                ['no', 'No, all stay as they were'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 py-1">
                <input
                  type="radio"
                  name="changed"
                  value={value}
                  required
                  checked={data.changed === value}
                  onChange={() => setData('changed', value)}
                />
                {label}
              </label>
            ))}
            {errors.changed ? <p className="text-red-700">{errors.changed}</p> : null}
          </fieldset>
          <Field
            label="Your answer"
            name="answer"
            error={errors.answer}
            hint="Go into the reason they gave. Please write it yourself: the candidate asked for a person."
          >
            <TextArea
              name="answer"
              rows={6}
              required
              minLength={LOOK_AGAIN_TEXT.answer.min}
              maxLength={LOOK_AGAIN_TEXT.answer.max}
              value={data.answer}
              onChange={(event) => setData('answer', event.target.value)}
            />
          </Field>
          <div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="read"
                className="mt-0.5"
                checked={data.read}
                onChange={(event) => setData('read', event.target.checked)}
              />
              I have read the reason and the answers in the interview myself.
            </label>
            {errors.read ? <p className="mt-1 text-sm text-red-700">{errors.read}</p> : null}
          </div>
          <Button disabled={processing || !data.changed || !data.read || !data.answer.trim()}>
            Send the answer
          </Button>
        </form>
      </Card>
    </div>
  )
}
