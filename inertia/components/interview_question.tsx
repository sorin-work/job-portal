import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Card, TextArea } from '~/components/ui'
import { AnswerSignalsLine, useAnswerSignals } from '~/components/interview_signals'
import { INTERVIEW_ANSWER_MAX, clockText } from '@domain/interview'
import type { BrowserSignals } from '@domain/answer_recording'
import type { AnswerSignals } from '@domain/interview_signals'

/** Unsent text, kept in this browser until the server has the answer. */
export const drafts = {
  read(key: string) {
    try {
      return localStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  },
  write(key: string, text: string) {
    try {
      if (text) localStorage.setItem(key, text)
      else localStorage.removeItem(key)
    } catch {}
  },
  /** Everything that starts with this, for an interview that is over. */
  clear(prefix: string) {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(prefix)) localStorage.removeItem(key)
      }
    } catch {}
  },
}

/**
 * Counts down from what the server said was left. The server decides; this
 * only shows it.
 */
export function useSecondsLeft(secondsLeft: number) {
  const [left, setLeft] = useState(secondsLeft)
  useEffect(() => {
    const end = Date.now() + secondsLeft * 1000
    const tick = () => setLeft((end - Date.now()) / 1000)
    tick()
    const timer = setInterval(tick, 500)
    return () => clearInterval(timer)
  }, [secondsLeft])
  return left
}

/**
 * One question and the box for its answer. Give it the question as `key`, so
 * that the next one starts with an empty box.
 */
export default function InterviewQuestion(props: {
  number: number
  about?: string
  body: string
  secondsLeft: number
  draftKey?: string
  /** Only for a candidate who was told: notes how the answer is written. */
  records?: boolean
  sending: boolean
  onSend: (answer: string, signals: BrowserSignals | null) => void
}) {
  const { draftKey, onSend, sending } = props
  const [answer, setAnswer] = useState(() => (draftKey ? drafts.read(draftKey) : ''))
  const left = useSecondsLeft(props.secondsLeft)
  const box = useRef<HTMLTextAreaElement>(null)
  const sentAtTheEnd = useRef(false)
  const signals = useAnswerSignals(box, props.records ? draftKey : undefined, props.body)

  useEffect(() => box.current?.focus(), [])

  // When the time is up, what is there is sent; the server still takes it for
  // a moment. An empty answer tells it that nothing more comes.
  const timeUp = left <= -1
  useEffect(() => {
    if (!timeUp || sending || sentAtTheEnd.current) return
    sentAtTheEnd.current = true
    onSend(answer.trim(), signals())
  }, [timeUp, sending])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (answer.trim()) onSend(answer.trim(), signals())
  }

  const warning = left <= 0 ? 'The time is up.' : left <= 60 ? 'Less than a minute left.' : ''
  return (
    <Card>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3 text-sm text-slate-600">
          <span>
            Question {props.number}
            {props.about ? ` · ${props.about}` : ''}
          </span>
          <span role="timer" className={left <= 60 ? 'font-medium text-amber-700' : undefined}>
            {clockText(left)} left
          </span>
        </div>
        <span className="sr-only" role="status">
          {warning}
        </span>
        <p id="interview-question" className="text-lg whitespace-pre-line text-slate-900">
          {props.body}
        </p>
        <div>
          <label htmlFor="answer" className="mb-1 block text-sm font-medium text-slate-700">
            Your answer
          </label>
          <TextArea
            ref={box}
            name="answer"
            rows={8}
            maxLength={INTERVIEW_ANSWER_MAX}
            aria-describedby="interview-question answer-hint"
            value={answer}
            onChange={(e) => {
              setAnswer(e.target.value)
              if (draftKey) drafts.write(draftKey, e.target.value)
            }}
          />
          <p id="answer-hint" className="mt-1 text-xs text-slate-500">
            {answer.length > INTERVIEW_ANSWER_MAX * 0.8
              ? `${INTERVIEW_ANSWER_MAX - answer.length} characters left.`
              : 'A few sentences are enough. If you would rather not answer, say so and go on.'}
          </p>
        </div>
        <Button disabled={sending || !answer.trim()}>{sending ? 'Sending…' : 'Send answer'}</Button>
      </form>
    </Card>
  )
}

export function EarlierAnswers(props: {
  answered: Array<{ question: string; answer: string; signals?: AnswerSignals }>
}) {
  return (
    <dl className="space-y-4 text-sm">
      {props.answered.map((item, index) => (
        <div key={index}>
          <dt className="font-medium whitespace-pre-line text-slate-700">{item.question}</dt>
          <dd className="mt-1 break-words whitespace-pre-line text-slate-800">{item.answer}</dd>
          <AnswerSignalsLine signals={item.signals} answer={item.answer} />
        </div>
      ))}
    </dl>
  )
}
