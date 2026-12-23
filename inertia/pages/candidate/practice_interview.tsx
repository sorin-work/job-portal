import { Link } from '@inertiajs/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select } from '~/components/ui'
import InterviewQuestion from '~/components/interview_question'
import ReadAloud from '~/components/read_aloud'
import { PostFailed, Refused, postJson } from '~/lib/post_json'
import { MIN_SECONDS_FOR_QUESTION } from '@domain/interview'
import {
  PRACTICE_BLOCKS,
  PRACTICE_HOURS,
  PRACTICE_MINUTES,
  PRACTICE_QUESTIONS,
  type PracticeBlock,
  type PracticeTopics,
  type Remarks,
} from '@domain/practice_interview'

type Props = {
  practice: {
    block: PracticeBlock | null
    perMonth: number
    left: number
    resets: string
    fields: PracticeTopics[]
  }
}
/** What the server sends: the question, and everything so far for it to read again. */
type OpenQuestion = { question: string; seal: string }
type Answered = { question: string; answer: string; remarks: Remarks }

const FACTS: Array<[string, string]> = [
  [
    'What is stored',
    'Nothing you write, no question and no remark. They are only in this page: if you reload or leave it, the practice is gone and counts as used. We keep only that you practised, for the limit per month.',
  ],
  [
    'Who sees it',
    'Nobody but you. No company can see what you wrote, or that you practised at all.',
  ],
  [
    'Who asks',
    'An AI model, a computer program and not a person, as in a written interview here. It gets the topic and your answers, but not your name, your CV or your profile. It may be run by another company, so leave out what you would not want to send there.',
  ],
  [
    'How it goes',
    `${PRACTICE_QUESTIONS} questions about one topic and ${PRACTICE_MINUTES} minutes for your answers. The clock only runs while a question is waiting for you. When the time is up, what you have typed is sent.`,
  ],
  [
    'What the remarks are',
    'After each answer the program says what was clear and what was missing. It can be wrong. There is no score, and it says nothing about how a real interview or an application would go. In a real interview you get no remarks, and it can have more questions and topics.',
  ],
  [
    'What you do not have to say',
    'You never have to talk about your age, family, health, origin, religion or anything like it. You can leave out any question by saying so.',
  ],
]

function RemarksOn({ remarks }: { remarks: Remarks }) {
  const { clear, missing } = remarks
  if (!clear && !missing) {
    return <p className="text-sm text-slate-600">The program had no remarks on this answer.</p>
  }
  return (
    <dl className="space-y-3 text-sm">
      {clear ? (
        <div>
          <dt className="font-medium text-slate-700">What was clear</dt>
          <dd className="break-words text-slate-900">{clear}</dd>
        </div>
      ) : null}
      {missing ? (
        <div>
          <dt className="font-medium text-slate-700">What was missing</dt>
          <dd className="break-words text-slate-900">{missing}</dd>
        </div>
      ) : null}
    </dl>
  )
}

function Conversation({ answered }: { answered: Answered[] }) {
  return (
    <ol className="space-y-6">
      {answered.map((item, index) => (
        <li key={index} className="space-y-3">
          <p className="text-sm font-medium whitespace-pre-line text-slate-700">{item.question}</p>
          <p className="text-sm break-words whitespace-pre-line text-slate-800">{item.answer}</p>
          <div className="border-l-2 border-slate-200 pl-3">
            <RemarksOn remarks={item.remarks} />
          </div>
        </li>
      ))}
    </ol>
  )
}

/**
 * Three questions with remarks. The whole conversation lives in the state of
 * this page and nowhere else, not even in the browser's storage.
 */
export default function PracticeInterview({ practice }: Props) {
  const [picked, setPicked] = useState('0-0')
  const [state, setState] = useState<'start' | 'starting' | 'asking' | 'sending' | 'read' | 'over'>(
    'start'
  )
  const [left, setLeft] = useState(practice.left)
  const [open, setOpen] = useState<OpenQuestion | null>(null)
  const [next, setNext] = useState<OpenQuestion | null>(null)
  const [answered, setAnswered] = useState<Answered[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [seconds, setSeconds] = useState(PRACTICE_MINUTES * 60)
  const askedAt = useRef(0)
  const abort = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const under = state === 'asking' || state === 'sending' || state === 'read'
  useEffect(() => {
    if (!under) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [under])

  // What is new is at the top, so that is where a screen reader goes on.
  useEffect(() => {
    if (state === 'read' || state === 'over') heading.current?.focus()
  }, [state, answered.length])

  const [fieldIndex, topicIndex] = picked.split('-').map(Number)
  const topic = practice.fields[fieldIndex].topics[topicIndex]

  /** Null when it did not work; `failed` gets what to show, unless the page is gone. */
  async function ask<Result>(
    url: string,
    body: unknown,
    failed: (problem: string, status: number) => void
  ) {
    const request = new AbortController()
    abort.current = request
    setProblem(null)
    try {
      return await postJson<Result & { left: number }>(url, body, request.signal)
    } catch (error) {
      if (request.signal.aborted) return null
      const known = error instanceof PostFailed ? error : null
      const said = error instanceof Refused ? error.message : null
      failed(known?.shown || said || 'That did not work. Please try again.', known?.status ?? 0)
      return null
    }
  }

  function show(question: OpenQuestion) {
    setOpen(question)
    setNext(null)
    askedAt.current = Date.now()
    setState('asking')
  }

  async function start(event: FormEvent) {
    event.preventDefault()
    setState('starting')
    const result = await ask<OpenQuestion>(
      '/practice-interview',
      { field: practice.fields[fieldIndex].field, topic },
      (text) => {
        setProblem(text)
        setState('start')
      }
    )
    if (!result) return
    setLeft(result.left)
    setAnswered([])
    setSeconds(PRACTICE_MINUTES * 60)
    show(result)
  }

  async function send(answer: string) {
    // The time was up and the box empty: there is nothing to say about that.
    if (!answer) return setState('over')
    const remaining = seconds - (Date.now() - askedAt.current) / 1000
    const last = remaining < MIN_SECONDS_FOR_QUESTION
    setState('sending')
    const result = await ask<{ remarks: Remarks; next: OpenQuestion | null }>(
      '/practice-interview/answers',
      { seal: open!.seal, answer, last },
      (text, status) => {
        // This one cannot go on, whatever is sent.
        if (status === 409) {
          setProblem(text)
          return setState('over')
        }
        setProblem(`${text} Your answer is still in the box.`)
        // The wait was not theirs.
        setSeconds(remaining)
        askedAt.current = Date.now()
        setState('asking')
      }
    )
    if (!result) return
    setLeft(result.left)
    setSeconds(remaining)
    setAnswered((before) => [
      ...before,
      { question: open!.question, answer, remarks: result.remarks },
    ])
    setNext(result.next)
    setState(result.next ? 'read' : 'over')
  }

  const latest = answered.at(-1)
  const many = (count: number) => (count === 1 ? '1 practice interview' : `${count} practices`)
  return (
    <AppLayout title="Practice interview">
      <Link href="/profile" className="text-sm text-brand-700 hover:underline">
        Your profile
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">Practice interview</h1>
      <p className="mb-6 text-slate-600">
        Nothing of it is stored, and no company learns that you practised.
      </p>
      <div className="space-y-6">
        {problem ? <Alert kind="error">{problem}</Alert> : null}

        {state === 'start' || state === 'starting' ? (
          <Card>
            <h2 className="mb-3 font-semibold">Before you start</h2>
            <dl className="space-y-3 text-sm">
              {FACTS.map(([term, text]) => (
                <div key={term}>
                  <dt className="font-medium text-slate-700">{term}</dt>
                  <dd className="text-slate-800">{text}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 border-t border-slate-200 pt-5">
              {practice.block && practice.block !== 'used' ? (
                <Alert kind="info">{PRACTICE_BLOCKS[practice.block]}</Alert>
              ) : left === 0 ? (
                <Alert kind="info">
                  {PRACTICE_BLOCKS.used} There are new ones from {practice.resets}.
                </Alert>
              ) : (
                <form onSubmit={start} className="space-y-4">
                  <Field label="What would you like to talk about?" name="topic">
                    <Select
                      name="topic"
                      value={picked}
                      disabled={state === 'starting'}
                      onChange={(e) => setPicked(e.target.value)}
                    >
                      {practice.fields.map((field, index) => (
                        <optgroup key={field.field} label={field.label}>
                          {field.topics.map((title, place) => (
                            <option key={title} value={`${index}-${place}`}>
                              {title}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button disabled={state === 'starting'}>
                      {state === 'starting' ? 'The first question is being written…' : 'Start'}
                    </Button>
                    <span className="text-sm text-slate-500">
                      {left} of {practice.perMonth} left this month
                    </span>
                  </div>
                </form>
              )}
            </div>
          </Card>
        ) : null}

        {(state === 'asking' || state === 'sending') && open ? (
          // Kept while it is being sent, so that the answer is still there if that fails.
          <div hidden={state === 'sending'}>
            <InterviewQuestion
              key={open.seal}
              number={answered.length + 1}
              about={topic}
              body={open.question}
              secondsLeft={seconds}
              sending={state === 'sending'}
              onSend={(answer) => void send(answer)}
              tools={() => <ReadAloud text={open.question} request={null} silenced={false} />}
            />
          </div>
        ) : null}
        {state === 'sending' ? (
          <Card>
            <p role="status" className="text-slate-700">
              Your answer is being read…
            </p>
            <p className="mt-1 text-sm text-slate-500">
              This can take a minute or two. The clock is stopped meanwhile.
            </p>
          </Card>
        ) : null}

        {(state === 'read' || state === 'over') && latest ? (
          <Card>
            <h2 ref={heading} tabIndex={-1} className="mb-3 font-semibold outline-none">
              Remarks on your answer to question {answered.length}
            </h2>
            <RemarksOn remarks={latest.remarks} />
            {next ? (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button type="button" onClick={() => show(next)}>
                  Next question
                </Button>
                <span className="text-sm text-slate-500">
                  The clock goes on with it. Go on within {PRACTICE_HOURS} hours.
                </span>
              </div>
            ) : null}
          </Card>
        ) : null}
        {state === 'over' ? (
          <Card>
            <h2 className="mb-1 font-semibold">That was the practice</h2>
            <p className="mb-4 text-sm text-slate-700">
              {latest
                ? 'It is gone when you leave this page. If you want to keep something, copy it now.'
                : 'It ended before there were any remarks.'}{' '}
              {left
                ? `You have ${many(left)} left this month.`
                : `There are new ones from ${practice.resets}.`}
            </p>
            {left ? (
              <Button type="button" variant="secondary" onClick={() => setState('start')}>
                Practise again
              </Button>
            ) : null}
          </Card>
        ) : null}

        {answered.length && state !== 'start' && state !== 'starting' ? (
          <Card>
            <details>
              <summary className="cursor-pointer text-sm font-medium text-slate-700">
                Your answers so far, with the remarks ({answered.length})
              </summary>
              <div className="mt-4">
                <Conversation answered={answered} />
              </div>
            </details>
          </Card>
        ) : null}
      </div>
    </AppLayout>
  )
}
