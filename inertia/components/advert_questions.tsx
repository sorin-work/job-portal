import { Link, router } from '@inertiajs/react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Card, Field, TextArea } from '~/components/ui'
import { Refused, postJson } from '~/lib/post_json'
import {
  QUESTION_LIMITS,
  SOURCES,
  type QuestionState,
  type Source,
  type Untold,
} from '@domain/advert_questions'

export type Questions = {
  published: Array<{ id: number; question: string; answer: string }>
  /** Null while nothing can be asked. */
  box: {
    machine: 'site' | 'company' | null
    team: 'yes' | 'sign_in' | 'verify' | 'no'
  } | null
  /** Only the viewer's own. */
  mine: Array<{ id: number; question: string; state: QuestionState; answer: string | null }>
}

type Says =
  | { kind: 'said'; answer: string | null; quote: string; source: Source }
  | { kind: 'not_said' }
  | { kind: 'untold'; topic: Untold }
  | { kind: 'unavailable' }

type Job = { id: number; path: string; company: { name: string } }

const linkClass = 'text-brand-700 hover:underline'

/** What was typed, for this tab only, so that signing in does not cost it. */
const kept = {
  read(id: number) {
    try {
      return sessionStorage.getItem(`question:${id}`) ?? ''
    } catch {
      return ''
    }
  },
  write(id: number, text: string) {
    try {
      if (text) sessionStorage.setItem(`question:${id}`, text)
      else sessionStorage.removeItem(`question:${id}`)
    } catch {}
  },
}

/** On the page of an advert: what the company answered, a box to ask, and one's own questions. */
export function AdvertQuestions({ job, questions }: { job: Job; questions: Questions }) {
  const { published, box, mine } = questions
  if (!published.length && !box && !mine.length) return null
  return (
    <section id="questions" aria-labelledby="questions-title" className="mt-10 space-y-6">
      <h2 id="questions-title" className="text-lg font-semibold">
        Questions about this job
      </h2>
      {published.length ? (
        <div>
          <dl className="space-y-4">
            {published.map(({ id, question, answer }) => (
              <div key={id}>
                <dt className="font-medium break-words">{question}</dt>
                <dd className="mt-1 break-words whitespace-pre-line text-slate-700">{answer}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-slate-500">Answered by {job.company.name}.</p>
        </div>
      ) : null}
      {mine.length ? <YourQuestions job={job} mine={mine} /> : null}
      {box ? <AskBox job={job} box={box} /> : null}
    </section>
  )
}

const STATES: Record<Exclude<QuestionState, 'answered'>, string> = {
  open: 'The team has it. You get an email when they answer.',
  set_aside: 'The team decided not to answer this question.',
  ended: 'The advert closed before the team answered.',
}

function YourQuestions({ job, mine }: { job: Job; mine: Questions['mine'] }) {
  return (
    <Card>
      <h3 className="mb-1 font-semibold">What you asked the team</h3>
      <p className="mb-4 text-xs text-slate-500">
        Only you see this. {job.company.name} reads the question and not who asked.
      </p>
      <ul className="space-y-4 text-sm">
        {mine.map((one) => (
          <li key={one.id}>
            <p className="font-medium break-words whitespace-pre-line">{one.question}</p>
            {one.state === 'answered' ? (
              <p className="mt-1 break-words whitespace-pre-line text-slate-700">{one.answer}</p>
            ) : (
              <p className="mt-1 text-slate-600">{STATES[one.state]}</p>
            )}
            <Button
              type="button"
              variant="link"
              className="mt-1 -ml-4 text-xs"
              aria-label={`Delete your question: ${one.question}`}
              onClick={() => {
                if (!confirm('Delete this question? The team does not see it any more.')) return
                router.delete(`${job.path}/questions/${one.id}`, { preserveScroll: true })
              }}
            >
              {one.state === 'open' ? 'Take it back' : 'Delete'}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function AskBox({ job, box }: { job: Job; box: NonNullable<Questions['box']> }) {
  const [question, setQuestion] = useState(() => kept.read(job.id))
  const [asked, setAsked] = useState<{ question: string; says: Says } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { min, max } = QUESTION_LIMITS.question

  useEffect(() => kept.write(job.id, question), [job.id, question])

  async function ask(event: FormEvent) {
    event.preventDefault()
    if (busy || !box.machine) return
    setError(null)
    setAsked(null)
    setBusy(true)
    try {
      const says = await postJson<Says>(`${job.path}/ask`, { question })
      setAsked({ question, says })
    } catch (problem) {
      setError(
        problem instanceof Refused
          ? problem.message
          : 'No answer arrived. Check your connection and try again.'
      )
    } finally {
      setBusy(false)
    }
  }

  const sent = () => {
    setQuestion('')
    setAsked(null)
  }
  const company = job.company.name
  return (
    <Card>
      <form onSubmit={ask} className="space-y-3">
        <Field
          label="Ask about this job"
          name="question"
          error={error ?? undefined}
          hint={
            box.machine
              ? `Your question goes to an AI model that ${
                  box.machine === 'company' ? `${company} has chosen` : 'this site uses'
                }. It reads this page and nothing else. Leave out your name and anything private.`
              : 'Leave out your name and anything private.'
          }
        >
          <TextArea
            name="question"
            rows={2}
            minLength={min}
            maxLength={max}
            required
            placeholder="Can I work from another country?"
            value={question}
            aria-describedby={error ? 'question-error' : undefined}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }}
          />
        </Field>
        {box.machine ? (
          <Button variant="secondary" disabled={busy || question.trim().length < min}>
            {busy ? 'Looking for it…' : 'Ask'}
          </Button>
        ) : null}
      </form>
      <div role="status" className="text-sm">
        {busy ? <p className="mt-3 text-slate-600">This can take a moment.</p> : null}
        {asked ? <Answer {...asked} /> : null}
      </div>
      {asked || !box.machine || error ? (
        <TeamOffer
          job={job}
          team={box.team}
          question={asked?.question ?? question}
          found={asked?.says.kind === 'said'}
          onSent={sent}
        />
      ) : null}
    </Card>
  )
}

const UNTOLD: Record<Untold, string> = {
  chances:
    'Nobody can tell you your chances here, and no AI model is asked about them. A person at the company decides, after you apply.',
  applicants: 'This page says nothing about other applicants.',
}

function Answer({ question, says }: { question: string; says: Says }) {
  return (
    <div className="mt-4 space-y-2 rounded-md bg-slate-50 p-4">
      <p className="break-words text-slate-500">You asked: {question}</p>
      {says.kind === 'said' ? (
        <>
          <p className="break-words text-slate-900">
            {says.answer ?? 'This is what the page says about it:'}
          </p>
          <blockquote className="border-l-2 border-brand-600 pl-3 break-words text-slate-700">
            {says.quote}
          </blockquote>
          <p className="text-xs text-slate-500">
            {SOURCES[says.source]}. An AI model found this and can be wrong. What counts is the
            advert.
          </p>
        </>
      ) : (
        <p className="text-slate-900">
          {says.kind === 'untold'
            ? UNTOLD[says.topic]
            : says.kind === 'not_said'
              ? 'The advert does not say. An AI model looked for it and can be wrong.'
              : 'There is no automatic answer right now.'}
        </p>
      )}
    </div>
  )
}

function TeamOffer(props: {
  job: Job
  team: 'yes' | 'sign_in' | 'verify' | 'no'
  question: string
  found: boolean
  onSent: () => void
}) {
  const { job, team, question } = props
  const [busy, setBusy] = useState(false)
  if (team === 'no') {
    return <Note>Only candidates can ask the team.</Note>
  }
  if (team !== 'yes') {
    return (
      <Note>
        {props.found ? 'Not what you wanted to know? ' : ''}You can ask the team of{' '}
        {job.company.name}.{' '}
        {team === 'verify' ? (
          <>
            <Link href="/verify-email" className={linkClass}>
              Confirm your email address
            </Link>{' '}
            first, because the answer comes by email.
          </>
        ) : (
          <>
            <Link href={`/login?next=${encodeURIComponent(job.path)}`} className={linkClass}>
              Sign in
            </Link>{' '}
            or{' '}
            <Link href="/register" className={linkClass}>
              create an account
            </Link>{' '}
            first, because the answer comes by email.
          </>
        )}
      </Note>
    )
  }

  function send() {
    router.post(
      `${job.path}/questions`,
      { question },
      {
        preserveScroll: true,
        onStart: () => setBusy(true),
        onFinish: () => setBusy(false),
        // A refusal comes back as a page as well, with the reason at the top.
        onSuccess: (page) => {
          const { flash } = page.props as unknown as { flash: { error: string | null } }
          if (!flash.error) props.onSent()
        },
      }
    )
  }
  return (
    <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-sm">
      <p className="text-slate-600">
        {props.found ? 'Not what you wanted to know? ' : ''}
        The team of {job.company.name} gets your question without your name, and is not told that it
        was you if you apply later. You get an email with the answer. They may put the question on
        this page, in their own words and without you.
      </p>
      <Button
        type="button"
        disabled={busy || question.trim().length < QUESTION_LIMITS.question.min}
        onClick={send}
      >
        Send to the team
      </Button>
    </div>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="mt-4 border-t border-slate-200 pt-4 text-sm text-slate-600">{children}</p>
}
