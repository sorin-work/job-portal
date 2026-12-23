import { Link, router, usePoll } from '@inertiajs/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Select } from '~/components/ui'
import CodeEditor, { CodeBlock } from '~/components/code_editor'
import TestResults, { joinResults } from '~/components/test_results'
import { OnBreak, TimeChoice, minutesText, useTimeChoice } from '~/components/adjustments'
import { drafts, useSecondsLeft } from '~/components/interview_question'
import { PostFailed, postJson } from '~/lib/post_json'
import { breakSeconds, type MoreTime } from '@domain/adjustments'
import { clockText } from '@domain/interview'
import {
  CODE_LANGUAGES,
  CODE_MAX,
  EXERCISE_BLOCKS,
  EXERCISE_TERMS,
  MAX_RUNS,
  passedOf,
  type AttemptEnd,
  type AttemptStatus,
  type CodeLanguage,
  type ExerciseBlock,
  type ExerciseTest,
  type TestResult,
} from '@domain/coding'

type Task = {
  html: string
  starters: Partial<Record<CodeLanguage, string>>
  tests: ExerciseTest[]
  results: TestResult[] | null
}

type ExerciseProps = {
  id: number
  applicationId: number
  status: AttemptStatus
  endReason: AttemptEnd | null
  block: ExerciseBlock | null
  expired: boolean
  expiresAt: string
  job: { title: string; company: string }
  minutes: number
  /** What is chosen at first, where a start and so a choice is possible. */
  timeChoice: MoreTime | null
  onBreak: boolean
  breakSecondsLeft: number
  languages: CodeLanguage[]
  hasHiddenTests: boolean
  paused: boolean
  running: boolean
  canRun: boolean
  secondsLeft: number
  runsLeft: number
  task: Task | null
  written: { language: CodeLanguage; code: string } | null
}

const SAVE_EVERY_MS = 20_000

function AnotherWay({ exercise }: { exercise: ExerciseProps }) {
  const started = exercise.status === 'active'
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Would you rather show your work in another way?</h2>
      <p className="mb-3 text-sm text-slate-600">
        That is fine and does not count against you. The team of {exercise.job.company} is told, and
        your application stays as it is.
      </p>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          const question = started
            ? 'Stop the exercise and tell the team? They can read the code you have written so far. You cannot go back to it.'
            : 'Tell the team that you would rather not do this exercise? You cannot start it afterwards.'
          if (confirm(question)) router.post(`/exercises/${exercise.id}/decline`)
        }}
      >
        I would rather not do this exercise
      </Button>
    </Card>
  )
}

function Introduction({ exercise }: { exercise: ExerciseProps }) {
  const [consent, setConsent] = useState(false)
  const [starting, setStarting] = useState(false)
  const [time, setTime] = useTimeChoice(exercise.timeChoice)
  const { company } = exercise.job
  const languages = exercise.languages.map((language) => CODE_LANGUAGES[language])
  // Whoever changes what happens to the code raises EXERCISE_TERMS.
  const facts: Array<[string, string]> = [
    [
      'What it is',
      `A small program that you write and run here in the browser, in ${languages.join(' or ')}. You see the task when you start.`,
    ],
    [
      'How long it takes',
      `Up to ${exercise.minutes} minutes from the start; you can choose more below. You can take breaks, ${minutesText(breakSeconds(exercise.minutes))} in all, during which the task is hidden and the clock is stopped. Closing the page alone does not stop it. It stands still while your code is running, and when running code does not work here. When the time is up, what you have written is handed in.`,
    ],
    [
      'How it is tested',
      `You can run your code against example tests up to ${MAX_RUNS} times.${
        exercise.hasHiddenTests
          ? ' There are further tests that you do not see. They are run once, with what you hand in.'
          : ''
      }`,
    ],
    [
      'What is stored',
      'Your code, saved while you write, and every run with the code as it was then, its time and its results. Your code runs in a separate program without a network. Do not put anything private into it.',
    ],
    [
      'Who reads it',
      `The team of ${company}, once it is over: the code, the results and all runs. A person decides about your application. Results move or reject nobody.`,
    ],
  ]

  function submit(event: FormEvent) {
    event.preventDefault()
    router.post(
      `/exercises/${exercise.id}/start`,
      { consent, terms: EXERCISE_TERMS, ...time },
      { onStart: () => setStarting(true), onFinish: () => setStarting(false) }
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-3 font-semibold">Before you start</h2>
        <dl className="space-y-3 text-sm">
          {facts.map(([term, text]) => (
            <div key={term}>
              <dt className="font-medium text-slate-700">{term}</dt>
              <dd className="text-slate-800">{text}</dd>
            </div>
          ))}
        </dl>
        {exercise.block ? (
          <div className="mt-5">
            <Alert kind="info">{EXERCISE_BLOCKS[exercise.block]}</Alert>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4 border-t border-slate-200 pt-5">
            <TimeChoice minutes={exercise.minutes} value={time} onChange={setTime} />
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                I have read this. I agree that my code and its runs are stored, and that the team of{' '}
                {company} reads them.
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={!consent || starting}>Start, and start the clock</Button>
              <span className="text-sm text-slate-500">
                Possible until {new Date(exercise.expiresAt).toLocaleDateString()}
              </span>
            </div>
          </form>
        )}
      </Card>
      <AnotherWay exercise={exercise} />
    </div>
  )
}

/** Counts down from what the server said, and says once when nothing is left. */
function Clock({ secondsLeft, onUp }: { secondsLeft: number; onUp: () => void }) {
  const left = useSecondsLeft(secondsLeft)
  const said = useRef(false)
  useEffect(() => {
    if (left > -1 || said.current) return
    said.current = true
    onUp()
  }, [left])
  const warning =
    left <= 0
      ? 'The time is up.'
      : left <= 60
        ? 'Less than a minute left.'
        : left <= 300
          ? 'Less than five minutes left.'
          : ''
  return (
    <>
      <span role="timer" className={left <= 300 ? 'font-medium text-amber-700' : undefined}>
        {clockText(left)} left
      </span>
      <span className="sr-only" role="status">
        {warning}
      </span>
    </>
  )
}

/**
 * The task and the editor. Running is a request of its own that waits for the
 * runner; when a proxy cuts it off, this looks for the results every few
 * seconds. The editor is locked meanwhile, because the clock stands still.
 */
function Working({ exercise, task }: { exercise: ExerciseProps; task: Task }) {
  const { id, languages, written } = exercise
  const draftKey = (language: string) => `exercise-${id}-${language}`
  const [language, setLanguage] = useState<CodeLanguage>(() => {
    const last = drafts.read(draftKey('language')) as CodeLanguage
    return languages.includes(last) ? last : (written?.language ?? languages[0])
  })
  const [codes, setCodes] = useState(
    () =>
      Object.fromEntries(
        languages.map((key) => [
          key,
          drafts.read(draftKey(key)) ||
            (written?.language === key ? written.code : (task.starters[key] ?? '')),
        ])
      ) as Record<CodeLanguage, string>
  )
  const code = codes[language]
  const [asking, setAsking] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const poll = usePoll(2000, { only: ['exercise'] }, { autoStart: false })
  const running = asking || exercise.running

  // What the server has. The timers read refs, they outlive a render.
  const stored = useRef(written ? `${written.language}\n${written.code}` : '')
  const now = useRef({ language, code, busy: false })
  now.current = { language, code, busy: running || sending }

  function change(text: string) {
    setCodes((all) => ({ ...all, [language]: text }))
    drafts.write(draftKey(language), text)
  }

  function choose(next: CodeLanguage) {
    setLanguage(next)
    drafts.write(draftKey('language'), next)
  }

  useEffect(() => {
    const timer = setInterval(async () => {
      const { busy, ...sent } = now.current
      if (busy || stored.current === `${sent.language}\n${sent.code}`) return
      try {
        const { saved } = await postJson<{ saved: boolean }>(`/exercises/${id}/save`, sent)
        if (saved) {
          stored.current = `${sent.language}\n${sent.code}`
          setSavedAt(new Date())
        } else if (!now.current.busy) {
          // Over or stopped, by another tab for example.
          router.reload({ only: ['exercise'] })
        }
      } catch {
        // It is in this browser as well, and the next round tries again.
      }
    }, SAVE_EVERY_MS)
    return () => clearInterval(timer)
  }, [id])

  useEffect(() => {
    if (!exercise.running || asking) return
    poll.start()
    return () => poll.stop()
  }, [exercise.running, asking])

  // An error page instead of an answer must not cover what was written.
  useEffect(() => {
    const quiet = [
      router.on('invalid', (event) => event.preventDefault()),
      router.on('exception', (event) => event.preventDefault()),
    ]
    return () => quiet.forEach((off) => off())
  }, [])

  async function run() {
    setAsking(true)
    setProblem(null)
    try {
      await postJson(`/exercises/${id}/run`, { language, code })
      stored.current = `${language}\n${code}`
    } catch (error) {
      setProblem(
        (error instanceof PostFailed && error.shown) ||
          'The results did not arrive. Your code is still here.'
      )
    }
    router.reload({ only: ['exercise'], onFinish: () => setAsking(false) })
  }

  const handIn = () => sendCode('hand-in', 'Your code could not be handed in.')
  const takeBreak = () => sendCode('break', 'The break did not start, and your clock goes on.')

  /** Both take the code along, because it cannot be saved afterwards. */
  function sendCode(path: 'hand-in' | 'break', failed: string) {
    let arrived = false
    router.post(
      `/exercises/${id}/${path}`,
      { language, code },
      {
        onStart: () => {
          setSending(true)
          setProblem(null)
        },
        onSuccess: () => (arrived = true),
        onFinish: () => {
          setSending(false)
          if (!arrived) {
            setProblem(`${failed} Your code is still here, please try again.`)
          }
        },
      }
    )
  }

  const { results } = task
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <h2 className="mb-2 font-semibold">The task</h2>
          <div
            className="prose-job space-y-3 text-sm text-slate-800 [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-slate-100 [&_pre]:p-3"
            dangerouslySetInnerHTML={{ __html: task.html }}
          />
          <p className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-500">
            Your program reads the input from its standard input and prints the answer. Spaces at
            the end of a line do not matter. It cannot write files, use a network or install
            packages.
            {exercise.hasHiddenTests
              ? ' What you hand in is also run against tests that you do not see here.'
              : ''}
          </p>
        </Card>
        <AnotherWay exercise={exercise} />
      </div>

      <div className="space-y-4 lg:col-span-3">
        {problem ? <Alert kind="error">{problem}</Alert> : null}
        <Card>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3 text-sm text-slate-600">
            <div>
              <label htmlFor="language" className="mb-1 block font-medium text-slate-700">
                Language
              </label>
              <Select
                name="language"
                value={language}
                disabled={running || sending}
                onChange={(event) => choose(event.target.value as CodeLanguage)}
              >
                {languages.map((key) => (
                  <option key={key} value={key}>
                    {CODE_LANGUAGES[key]}
                  </option>
                ))}
              </Select>
            </div>
            {running ? (
              <span role="timer">Clock stopped</span>
            ) : (
              <Clock secondsLeft={exercise.secondsLeft} onUp={handIn} />
            )}
          </div>
          <CodeEditor
            key={language}
            id="code"
            label={`Your ${CODE_LANGUAGES[language]} code`}
            language={language}
            value={code}
            onChange={change}
            readOnly={running || sending}
            maxLength={CODE_MAX}
          />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {exercise.canRun ? (
              <Button
                type="button"
                variant="secondary"
                disabled={running || sending || !code.trim() || exercise.runsLeft === 0}
                onClick={() => void run()}
              >
                {running ? 'Running…' : 'Run the example tests'}
              </Button>
            ) : null}
            <Button
              type="button"
              disabled={running || sending}
              onClick={() => {
                if (confirm('Hand in your code? You cannot change it afterwards.')) handIn()
              }}
            >
              {sending ? 'Handing in…' : 'Hand in'}
            </Button>
            {exercise.breakSecondsLeft > 0 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={running || sending}
                onClick={takeBreak}
              >
                Take a break
              </Button>
            ) : null}
            <Button
              type="button"
              variant="link"
              disabled={running || sending}
              onClick={() => {
                if (confirm(`Start again with an empty task in ${CODE_LANGUAGES[language]}?`)) {
                  change(task.starters[language] ?? '')
                }
              }}
            >
              Start over
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {savedAt ? `Saved at ${savedAt.toLocaleTimeString()}. ` : ''}
            {exercise.breakSecondsLeft > 0
              ? `Breaks left: ${minutesText(exercise.breakSecondsLeft)}. `
              : ''}
            {exercise.runsLeft <= 20 ? `${exercise.runsLeft} runs left.` : ''}
          </p>
        </Card>
        <Card>
          <h2 className="mb-1 font-semibold">Example tests</h2>
          <p role="status" className="mb-3 text-sm text-slate-600">
            {running
              ? 'Your code is running…'
              : results
                ? `Last run: ${passedOf(results)} of ${results.length} passed.`
                : 'Not run yet.'}
          </p>
          <TestResults label="Example" tests={joinResults(task.tests, results)} />
        </Card>
      </div>
    </div>
  )
}

/** The clock stands still: the runner was down, or the team gave more time. */
function Paused({ exercise }: { exercise: ExerciseProps }) {
  const [busy, setBusy] = useState(false)
  const [time, setTime] = useTimeChoice(exercise.timeChoice)
  const go = (path: string, data: Record<string, boolean>) =>
    router.post(
      `/exercises/${exercise.id}/${path}`,
      exercise.timeChoice ? { ...data, ...time } : data,
      {
        onStart: () => setBusy(true),
        onFinish: () => setBusy(false),
      }
    )
  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-1 font-semibold">Your clock is stopped</h2>
        <p className="mb-4 text-sm text-slate-600">
          Your code is saved
          {exercise.timeChoice ? '' : `, and you have ${clockText(exercise.secondsLeft)} left`}. The
          clock goes on when you do. If running code does not work at the moment, you can come back
          later, until {new Date(exercise.expiresAt).toLocaleString()}, or go on without running it.
          The team can see that it was not your doing.
        </p>
        {exercise.timeChoice ? (
          <div className="mb-4">
            <TimeChoice minutes={exercise.minutes} value={time} onChange={setTime} />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy} onClick={() => go('resume', {})}>
            Go on
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => go('resume', { without: true })}
          >
            Go on without running code
          </Button>
        </div>
      </Card>
      <AnotherWay exercise={exercise} />
    </div>
  )
}

function Over({ exercise }: { exercise: ExerciseProps }) {
  const { company } = exercise.job
  const [title, text] =
    exercise.status === 'declined'
      ? [
          'You would rather show your work in another way',
          `The team of ${company} knows. Nothing else about your application has changed.`,
        ]
      : exercise.endReason === 'time'
        ? [
            'The time is up',
            `The team of ${company} can read what you had written by then, and knows that the time ran out.`,
          ]
        : exercise.endReason === 'abandoned'
          ? [
              'This exercise is closed',
              `It was open for a long time. The team of ${company} can let you continue.`,
            ]
          : ['Handed in, thank you', `The team of ${company} can read your code now.`]

  useEffect(() => drafts.clear(`exercise-${exercise.id}-`), [exercise.id])

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-1 font-semibold">{title}</h2>
        <p className="text-sm text-slate-700">{text}</p>
      </Card>
      {exercise.written ? (
        <Card>
          <h2 className="mb-3 font-semibold">
            Your code ({CODE_LANGUAGES[exercise.written.language]})
          </h2>
          <CodeBlock label="Your code" code={exercise.written.code} />
        </Card>
      ) : null}
    </div>
  )
}

export default function CandidateExercise({ exercise }: { exercise: ExerciseProps }) {
  const { job } = exercise
  return (
    <AppLayout title={`Coding exercise: ${job.title}`} wide={exercise.task !== null}>
      <Link
        href={`/applications/${exercise.applicationId}`}
        className="text-sm text-brand-700 hover:underline"
      >
        Your application
      </Link>
      <h1 className="text-2xl font-semibold">Coding exercise: {job.title}</h1>
      <p className="mb-6 text-slate-600">{job.company}</p>

      {exercise.status === 'invited' && exercise.expired ? (
        <Card>
          <h2 className="mb-1 font-semibold">This invitation has run out</h2>
          <p className="text-sm text-slate-700">
            It was valid until {new Date(exercise.expiresAt).toLocaleDateString()}. The team of{' '}
            {job.company} can send you a new one.
          </p>
        </Card>
      ) : exercise.status === 'invited' && exercise.block !== 'closed' ? (
        <Introduction exercise={exercise} />
      ) : exercise.block ? (
        <Alert kind="info">{EXERCISE_BLOCKS[exercise.block]}</Alert>
      ) : exercise.task ? (
        <Working exercise={exercise} task={exercise.task} />
      ) : exercise.onBreak ? (
        <OnBreak
          what="The task"
          breakSecondsLeft={exercise.breakSecondsLeft}
          secondsLeft={exercise.secondsLeft}
          onBack={(done) => router.post(`/exercises/${exercise.id}/back`, {}, { onFinish: done })}
        />
      ) : exercise.paused ? (
        <Paused exercise={exercise} />
      ) : (
        <Over exercise={exercise} />
      )}
    </AppLayout>
  )
}
