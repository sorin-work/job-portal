import { router } from '@inertiajs/react'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Card } from '~/components/ui'
import { minutesText } from '~/components/adjustments'
import { drafts, useSecondsLeft } from '~/components/interview_question'
import QuestionText from '~/components/question_text'
import { PostFailed, postJson } from '~/lib/post_json'
import { clockText } from '@domain/interview'

export type RunningAttempt = {
  id: number
  secondsLeft: number
  onBreak: boolean
  breakSecondsLeft: number
  questions: Array<{ prompt: string; options: string[]; several: boolean; chosen: number[] }>
}

type Ticks = Record<number, number[]>

const RETRY_MS = 4000

/** What this browser could not send yet, from before a reload. */
function readUnsent(key: string, attempt: RunningAttempt): Ticks {
  try {
    const stored = JSON.parse(drafts.read(key) || '{}') as Ticks
    return Object.fromEntries(
      Object.entries(stored).filter(
        ([index, ticks]) => attempt.questions[Number(index)] && Array.isArray(ticks)
      )
    )
  } catch {
    return {}
  }
}

/**
 * A test that is being taken. Every tick goes to the server at once; while
 * the connection is gone the ticks wait in this browser and are tried again.
 * The clock here only shows what the server said, and when it is at zero the
 * page hands in by itself.
 */
export default function RunningSkillTest({ attempt }: { attempt: RunningAttempt }) {
  const { id, questions } = attempt
  const draftKey = `skill-test-${id}`
  const unsent = useRef<Ticks>({})
  const [ticks, setTicks] = useState<Ticks>(() => {
    unsent.current = readUnsent(draftKey, attempt)
    const saved = Object.fromEntries(questions.map(({ chosen }, index) => [index, chosen]))
    return { ...saved, ...unsent.current }
  })
  const [offline, setOffline] = useState(false)
  const [handingIn, setHandingIn] = useState(false)
  const wantsToFinish = useRef(false)
  const wantsBreak = useRef(false)
  const [pausing, setPausing] = useState(false)
  const sending = useRef(false)
  const retry = useRef<number | undefined>(undefined)
  const gone = useRef(false)
  const left = useSecondsLeft(attempt.secondsLeft)

  /** One request at a time, so an older tick never overtakes a newer one. */
  async function flush() {
    if (sending.current || gone.current) return
    const batch = { ...unsent.current }
    const finish = wantsToFinish.current
    if (!finish && !Object.keys(batch).length) {
      if (wantsBreak.current) startBreak()
      return
    }
    sending.current = true
    window.clearTimeout(retry.current)
    try {
      const { over } = await postJson<{ over: boolean }>(
        `/skill-tests/attempts/${id}/${finish ? 'finish' : 'answers'}`,
        {
          answers: Object.entries(batch).map(([question, choices]) => ({
            question: Number(question),
            choices,
          })),
        }
      )
      for (const [index, choices] of Object.entries(batch)) {
        if (unsent.current[Number(index)] === choices) delete unsent.current[Number(index)]
      }
      remember()
      setOffline(false)
      sending.current = false
      if (over) {
        drafts.write(draftKey, '')
        gone.current = true
        router.reload()
      } else void flush()
    } catch (error) {
      sending.current = false
      if (gone.current) return
      const status = error instanceof PostFailed ? error.status : 0
      // What this browser kept does not fit the questions; the server has the
      // answers that do.
      if (status === 422 && Object.keys(batch).length) {
        unsent.current = {}
        remember()
        void flush()
        return
      }
      if (status === 404) return router.reload()
      setOffline(true)
      retry.current = window.setTimeout(() => void flush(), RETRY_MS)
    }
  }

  function remember() {
    const { current } = unsent
    drafts.write(draftKey, Object.keys(current).length ? JSON.stringify(current) : '')
  }

  function tick(index: number, choices: number[]) {
    setTicks((now) => ({ ...now, [index]: choices }))
    unsent.current[index] = choices
    remember()
    void flush()
  }

  function handIn() {
    wantsToFinish.current = true
    setHandingIn(true)
    void flush()
  }

  /** Once every tick has arrived: none is taken during a break. */
  function startBreak() {
    wantsBreak.current = false
    router.post(`/skill-tests/attempts/${id}/break`, {}, { onFinish: () => setPausing(false) })
  }

  function takeBreak() {
    wantsBreak.current = true
    setPausing(true)
    void flush()
  }

  useEffect(() => {
    gone.current = false
    void flush()
    const online = () => void flush()
    window.addEventListener('online', online)
    return () => {
      gone.current = true
      window.clearTimeout(retry.current)
      window.removeEventListener('online', online)
    }
  }, [])

  const timeUp = left <= 0
  useEffect(() => {
    if (timeUp) handIn()
  }, [timeUp])

  const open = questions.filter((_, index) => !ticks[index]?.length).length
  const warning = timeUp ? 'The time is up.' : left <= 60 ? 'Less than a minute left.' : ''

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const missing =
          open === 1 ? '1 question has no answer.' : `${open} questions have no answer.`
        if (!open || confirm(`${missing} Hand in anyway?`)) handIn()
      }}
      className="space-y-6"
    >
      <div className="sticky top-0 z-10 flex flex-wrap items-baseline justify-between gap-3 border-b border-slate-200 bg-white py-3 text-sm text-slate-700">
        <span>
          {questions.length - open} of {questions.length} answered
        </span>
        <span role="timer" className={left <= 60 ? 'font-medium text-amber-700' : undefined}>
          {clockText(left)} left
        </span>
        <span className="sr-only" role="status">
          {warning}
        </span>
      </div>
      {offline ? (
        <Alert kind="error">
          The connection is gone. Your last answers are kept in this browser and sent as soon as it
          is back. The clock goes on. If this message stays, reload the page.
        </Alert>
      ) : null}
      {questions.map((question, index) => (
        <Card key={index}>
          <fieldset disabled={handingIn || pausing}>
            <legend className="mb-3 w-full text-slate-900">
              <span className="block text-sm text-slate-600">
                Question {index + 1}
                {question.several ? ' · several answers are right' : ' · one answer is right'}
              </span>
              <QuestionText text={question.prompt} />
            </legend>
            <div className="space-y-2">
              {question.options.map((option, choice) => {
                const chosen = ticks[index] ?? []
                return (
                  <label key={choice} className="flex items-start gap-2 text-sm">
                    <input
                      type={question.several ? 'checkbox' : 'radio'}
                      name={`question-${index}`}
                      className="mt-1"
                      checked={chosen.includes(choice)}
                      onChange={(event) =>
                        tick(
                          index,
                          !question.several
                            ? [choice]
                            : event.target.checked
                              ? [...chosen, choice]
                              : chosen.filter((other) => other !== choice)
                        )
                      }
                    />
                    <span className="min-w-0 break-words">
                      <QuestionText text={option} />
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        </Card>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={handingIn || pausing}>{handingIn ? 'Handing in…' : 'Hand in'}</Button>
        {attempt.breakSecondsLeft > 0 ? (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={handingIn || pausing}
              onClick={takeBreak}
            >
              Take a break
            </Button>
            <span className="text-sm text-slate-600">
              {minutesText(attempt.breakSecondsLeft)} of breaks left
            </span>
          </>
        ) : null}
      </div>
    </form>
  )
}
