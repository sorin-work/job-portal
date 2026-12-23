import { Link, router } from '@inertiajs/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, TextArea } from '~/components/ui'
import { OnBreak, TimeChoice, minutesText, useTimeChoice } from '~/components/adjustments'
import {
  Documents,
  FileLink,
  TaskText,
  type CaseFile,
  type ShownDocument,
} from '~/components/case_parts'
import { drafts, useSecondsLeft } from '~/components/interview_question'
import { PostFailed, postJson } from '~/lib/post_json'
import { breakSeconds, type MoreTime } from '@domain/adjustments'
import { clockText } from '@domain/interview'
import {
  CASE_ANSWER_MAX,
  CASE_BLOCKS,
  CASE_FILE_MEGABYTES,
  CASE_TERMS,
  laterText,
  wordsIn,
  type CaseBlock,
  type CaseEnd,
  type CaseStatus,
  type WayAnswer,
} from '@domain/written_case'

type Attempt = {
  id: number
  applicationId: number
  status: CaseStatus
  endReason: CaseEnd | null
  block: CaseBlock | null
  expired: boolean
  expiresAt: string
  job: { title: string; company: string }
  title: string
  minutes: number
  documentCount: number
  modelReads: boolean
  /** What is chosen at first, where a start and so a choice is possible. */
  timeChoice: MoreTime | null
  onBreak: boolean
  breakSecondsLeft: number
  paused: boolean
  secondsLeft: number
  task: { html: string; documents: ShownDocument[] } | null
  written: { text: string; savedAt: number | null; file: CaseFile | null } | null
  now: number
  way: { answer: WayAnswer | 'talk' | null; talkId: number | null; canTakeBack: boolean } | null
}

const SAVE_EVERY_MS = 10_000

function AnotherWay({ attempt }: { attempt: Attempt }) {
  const started = attempt.status === 'active'
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Would you rather show your work in another way?</h2>
      <p className="mb-3 text-sm text-slate-600">
        That is fine and does not count against you. You do not have to say why. The team of{' '}
        {attempt.job.company} is told and answers you, and your application stays as it is.
      </p>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          const question = started
            ? 'Stop the case and tell the team? They can read what you have written so far. You cannot go back to it by yourself.'
            : 'Tell the team that you would rather show your work in another way? You can change your mind until they answer.'
          if (confirm(question)) router.post(`/cases/${attempt.id}/decline`)
        }}
      >
        Ask for another way
      </Button>
    </Card>
  )
}

function Introduction({ attempt }: { attempt: Attempt }) {
  const [consent, setConsent] = useState(false)
  const [starting, setStarting] = useState(false)
  const [time, setTime] = useTimeChoice(attempt.timeChoice)
  const { company } = attempt.job
  const { documentCount, modelReads, minutes } = attempt
  const toRead =
    documentCount === 0
      ? ''
      : documentCount === 1
        ? ' and a document to read'
        : ` and ${documentCount} documents to read`
  // Whoever changes what happens to the answer raises CASE_TERMS.
  const facts: Array<[string, string]> = [
    [
      'What it is',
      `A case with the title "${attempt.title}": a task${toRead}. You see it when you start.`,
    ],
    [
      'What is asked for',
      `An answer in writing. You write it here in the browser, or hand in a PDF of up to ${CASE_FILE_MEGABYTES} MB, or both. Both count the same.`,
    ],
    [
      'How long it takes',
      `Up to ${minutes} minutes from the start; you can choose more below. You can take breaks, ${minutesText(breakSeconds(minutes))} in all, during which the task is hidden and the clock is stopped. Closing the page alone does not stop it. When the time is up, what is there is handed in, and the page tells you before.`,
    ],
    [
      'What is stored',
      'Your text, saved while you write, and your file. Both are deleted with your account. Do not put anything private into them.',
    ],
    [
      'Who reads it',
      `People of the team of ${company}, once it is over, next to a list of what a good answer shows. A person decides about your application. How long you took and whether you had breaks or more time is not shown to them.`,
    ],
    [
      'Whether an AI model reads it',
      modelReads
        ? 'Yes. A model may read your answer and suggest a score for each point on that list, with quotes from what you wrote. It is not told your name. People read the answer too, and what they say counts. The suggestions move or reject nobody.'
        : 'No. Only people read your answer.',
    ],
  ]

  function submit(event: FormEvent) {
    event.preventDefault()
    router.post(
      `/cases/${attempt.id}/start`,
      { consent, terms: CASE_TERMS, modelReads, ...time },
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
        {attempt.block ? (
          <div className="mt-5">
            <Alert kind="info">{CASE_BLOCKS[attempt.block]}</Alert>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4 border-t border-slate-200 pt-5">
            <TimeChoice minutes={minutes} value={time} onChange={setTime} />
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                I have read this. I agree that my answer is stored and that the team of {company}{' '}
                reads it{modelReads ? ', and that an AI model may read it' : ''}.
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={!consent || starting}>Start, and start the clock</Button>
              <span className="text-sm text-slate-500">
                Possible until {new Date(attempt.expiresAt).toLocaleDateString()}
              </span>
            </div>
          </form>
        )}
      </Card>
      {attempt.block === 'closed' ? null : <AnotherWay attempt={attempt} />}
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
        ? 'Less than a minute left. Then what is here is handed in.'
        : left <= 300
          ? 'Less than five minutes left. Then what is here is handed in.'
          : ''
  return (
    <div className="text-sm">
      <span role="timer" className={left <= 300 ? 'font-medium text-amber-700' : undefined}>
        {clockText(left)} left
      </span>
      <span className="ml-2 text-amber-700" role="status">
        {warning}
      </span>
    </div>
  )
}

type Kept = { text: string; at: number }

/** What this browser kept of the text, with the server's time of the last change. */
function readKept(key: string): Kept | null {
  try {
    const kept = JSON.parse(drafts.read(key)) as Partial<Kept>
    return typeof kept.text === 'string' && typeof kept.at === 'number' ? (kept as Kept) : null
  } catch {
    return null
  }
}

/**
 * The task and the answer. The text is saved on the server every few seconds and
 * in this browser at every key, so that neither a lost connection nor a closed
 * tab loses anything. A file is stored as soon as it is chosen.
 */
function Working({
  attempt,
  task,
  written,
}: {
  attempt: Attempt
  task: NonNullable<Attempt['task']>
  written: NonNullable<Attempt['written']>
}) {
  const { id } = attempt
  const draftKey = `case-${id}-text`
  // The clock of the browser may be wrong, so only what passes on it counts.
  const opened = useRef({ server: attempt.now, here: performance.now() })
  const serverNow = () => opened.current.server + performance.now() - opened.current.here

  const [text, setText] = useState(() =>
    laterText(readKept(draftKey), { text: written.text, at: written.savedAt })
  )
  const [busy, setBusy] = useState<'sending' | 'file' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [offline, setOffline] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  // What the server has. The timer reads refs, it outlives a render.
  const stored = useRef(written.text)
  const now = useRef({ text, busy })
  now.current = { text, busy }

  function change(value: string) {
    setText(value)
    drafts.write(draftKey, JSON.stringify({ text: value, at: serverNow() }))
  }

  useEffect(() => {
    let saving = false
    async function save() {
      const sent = now.current.text
      if (saving || now.current.busy === 'sending' || stored.current === sent) return
      saving = true
      try {
        const { saved } = await postJson<{ saved: boolean }>(`/cases/${id}/save`, { text: sent })
        setOffline(false)
        if (saved) {
          stored.current = sent
          setSavedAt(new Date())
        } else if (!now.current.busy) {
          // Over or stopped, by another tab for example.
          router.reload({ only: ['attempt'] })
        }
      } catch (error) {
        // It is in this browser as well, and the next round tries again.
        setOffline(true)
        if (error instanceof PostFailed && error.shown) setProblem(error.shown)
      } finally {
        saving = false
      }
    }
    const timer = setInterval(() => void save(), SAVE_EVERY_MS)
    const leaving = () => document.visibilityState === 'hidden' && void save()
    document.addEventListener('visibilitychange', leaving)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', leaving)
    }
  }, [id])

  // An error page instead of an answer must not cover what was written.
  useEffect(() => {
    const quiet = [
      router.on('invalid', (event) => event.preventDefault()),
      router.on('exception', (event) => event.preventDefault()),
    ]
    return () => quiet.forEach((off) => off())
  }, [])

  const handIn = () => send('hand-in', 'Your answer could not be handed in.')
  const takeBreak = () => send('break', 'The break did not start, and your clock goes on.')

  /**
   * Both take the text along, because it cannot be saved afterwards. Not when
   * nothing changed here: another tab may have written more since.
   */
  function send(path: 'hand-in' | 'break', failed: string) {
    let arrived = false
    router.post(`/cases/${id}/${path}`, text === stored.current ? {} : { text }, {
      onStart: () => {
        setBusy('sending')
        setProblem(null)
      },
      onSuccess: () => (arrived = true),
      onFinish: () => {
        setBusy(null)
        if (!arrived) setProblem(`${failed} Your text is still here, please try again.`)
      },
    })
  }

  function sendFile(file: File | undefined) {
    if (!file) return
    let arrived = false
    router.post(
      `/cases/${id}/file`,
      { file },
      {
        forceFormData: true,
        preserveScroll: true,
        onStart: () => {
          setBusy('file')
          setProblem(null)
        },
        onSuccess: () => (arrived = true),
        onError: (errors) => {
          arrived = true
          setProblem(errors.file ?? 'The file was not taken.')
        },
        onFinish: () => {
          setBusy(null)
          if (!arrived) setProblem('The file did not arrive. Please try again.')
          if (picker.current) picker.current.value = ''
        },
      }
    )
  }

  const words = wordsIn(text)
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="mb-2 font-semibold">{attempt.title}</h2>
        <TaskText html={task.html} />
        <Documents documents={task.documents} />
      </Card>

      <div className="space-y-4">
        {problem ? <Alert kind="error">{problem}</Alert> : null}
        {offline ? (
          <Alert kind="info">
            Saving does not work at the moment. Your text is kept in this browser and saved as soon
            as the connection is back.
          </Alert>
        ) : null}
        <Card>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <label htmlFor="answer" className="font-semibold">
              Your answer
            </label>
            <Clock secondsLeft={attempt.secondsLeft} onUp={handIn} />
          </div>
          <TextArea
            name="answer"
            rows={18}
            maxLength={CASE_ANSWER_MAX}
            value={text}
            readOnly={busy === 'sending'}
            onChange={(event) => change(event.target.value)}
          />
          <p className="mt-1 text-xs text-slate-500">
            {words} {words === 1 ? 'word' : 'words'}. It is saved while you write
            {savedAt ? `, last at ${savedAt.toLocaleTimeString()}` : ''}.
          </p>

          <div className="mt-4 border-t border-slate-200 pt-4 text-sm">
            {written.file ? (
              <p className="flex flex-wrap items-baseline gap-x-4">
                <span>
                  Your file: <FileLink file={written.file} />
                </span>
                <Button
                  type="button"
                  variant="link"
                  disabled={busy !== null}
                  onClick={() => {
                    if (confirm('Remove your file?')) {
                      router.delete(`/cases/${id}/file`, { preserveScroll: true })
                    }
                  }}
                >
                  Remove the file
                </Button>
              </p>
            ) : null}
            <label htmlFor="file" className="mt-2 mb-1 block font-medium text-slate-700">
              {written.file ? 'Put another file in its place' : 'Or hand in a file'}
            </label>
            <input
              ref={picker}
              id="file"
              type="file"
              accept="application/pdf,.pdf"
              aria-describedby="file-hint"
              disabled={busy !== null}
              onChange={(event) => sendFile(event.target.files?.[0])}
            />
            <p id="file-hint" className="mt-1 text-xs text-slate-500">
              One PDF of up to {CASE_FILE_MEGABYTES} MB. Other programs can save or print as PDF. It
              is stored as soon as you choose it, and has to arrive before the time is up.
            </p>
            <p role="status" className="mt-1">
              {busy === 'file' ? 'Sending the file…' : ''}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                if (confirm('Hand in your answer? You cannot change it afterwards.')) handIn()
              }}
            >
              {busy === 'sending' ? 'One moment…' : 'Hand in'}
            </Button>
            {attempt.breakSecondsLeft > 0 ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={takeBreak}
                >
                  Take a break
                </Button>
                <span className="text-xs text-slate-500">
                  Breaks left: {minutesText(attempt.breakSecondsLeft)}
                </span>
              </>
            ) : null}
          </div>
        </Card>
        <AnotherWay attempt={attempt} />
      </div>
    </div>
  )
}

/** The team gave a new clock, which starts when the candidate does. */
function Paused({ attempt }: { attempt: Attempt }) {
  const [busy, setBusy] = useState(false)
  const [time, setTime] = useTimeChoice(attempt.timeChoice)
  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-1 font-semibold">You can continue this case</h2>
        <p className="mb-4 text-sm text-slate-600">
          What you had is still there. Your clock starts from the beginning when you go on, until{' '}
          {new Date(attempt.expiresAt).toLocaleDateString()}.
        </p>
        <div className="mb-4">
          <TimeChoice minutes={attempt.minutes} value={time} onChange={setTime} />
        </div>
        <Button
          type="button"
          disabled={busy}
          onClick={() =>
            router.post(`/cases/${attempt.id}/resume`, time, {
              onStart: () => setBusy(true),
              onFinish: () => setBusy(false),
            })
          }
        >
          Go on, and start the clock
        </Button>
      </Card>
      <AnotherWay attempt={attempt} />
    </div>
  )
}

/** What became of the wish to do something else. */
function Wish({ attempt }: { attempt: Attempt }) {
  const { way, job } = attempt
  const [going, setGoing] = useState(false)
  if (!way) return null
  return (
    <Card>
      <h2 className="mb-1 font-semibold">You would rather show your work in another way</h2>
      <p className="text-sm text-slate-700">
        {way.answer === 'talk'
          ? `The team of ${job.company} would like to talk with you.`
          : way.answer === 'contacted'
            ? `The team of ${job.company} says that it is in touch with you directly.`
            : `The team of ${job.company} knows and will answer you. Nothing else about your application has changed.`}
      </p>
      {way.talkId ? (
        <p className="mt-2 text-sm">
          <Link href={`/talks/${way.talkId}`} className="font-medium text-brand-700 underline">
            Open the talk
          </Link>
        </p>
      ) : null}
      {way.canTakeBack ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          disabled={going}
          onClick={() =>
            router.post(
              `/cases/${attempt.id}/take-back`,
              {},
              { onStart: () => setGoing(true), onFinish: () => setGoing(false) }
            )
          }
        >
          I would like to do the case after all
        </Button>
      ) : null}
    </Card>
  )
}

function Over({ attempt }: { attempt: Attempt }) {
  const { company } = attempt.job
  const { written } = attempt
  const [title, text] =
    attempt.endReason === 'time'
      ? [
          'The time is up',
          `The team of ${company} can read what was there by then, and knows that the time ran out.`,
        ]
      : attempt.endReason === 'abandoned'
        ? [
            'This case is closed',
            `It was open for a long time. The team of ${company} can let you continue.`,
          ]
        : ['Handed in, thank you', `The team of ${company} can read your answer now.`]

  useEffect(() => drafts.clear(`case-${attempt.id}-`), [attempt.id])

  return (
    <div className="space-y-6">
      {attempt.status === 'declined' ? (
        <Wish attempt={attempt} />
      ) : (
        <Card>
          <h2 className="mb-1 font-semibold">{title}</h2>
          <p className="text-sm text-slate-700">{text}</p>
          <p className="mt-2 text-sm text-slate-600">
            {attempt.modelReads
              ? `An AI model may suggest scores for it to the team. They are not shown here; you can ask ${company} about them.`
              : 'No AI model reads it.'}
          </p>
        </Card>
      )}
      {written && (written.text || written.file) ? (
        <Card>
          <h2 className="mb-3 font-semibold">Your answer</h2>
          {written.text ? (
            <p className="text-sm break-words whitespace-pre-line text-slate-800">{written.text}</p>
          ) : null}
          {written.file ? (
            <p className="mt-3 text-sm">
              Your file: <FileLink file={written.file} />
            </p>
          ) : null}
        </Card>
      ) : null}
    </div>
  )
}

export default function CandidateCase({ attempt }: { attempt: Attempt }) {
  const { job } = attempt
  return (
    <AppLayout title={`Case: ${job.title}`} wide={attempt.task !== null}>
      <Link
        href={`/applications/${attempt.applicationId}`}
        className="text-sm text-brand-700 hover:underline"
      >
        Your application
      </Link>
      <h1 className="text-2xl font-semibold">A case for {job.title}</h1>
      <p className="mb-6 text-slate-600">{job.company}</p>

      {attempt.status === 'invited' && attempt.expired ? (
        <Card>
          <h2 className="mb-1 font-semibold">This invitation has run out</h2>
          <p className="text-sm text-slate-700">
            It was valid until {new Date(attempt.expiresAt).toLocaleDateString()}. The team of{' '}
            {job.company} can send you a new one.
          </p>
        </Card>
      ) : attempt.status === 'invited' && attempt.block !== 'closed' ? (
        <Introduction attempt={attempt} />
      ) : attempt.block ? (
        <Alert kind="info">{CASE_BLOCKS[attempt.block]}</Alert>
      ) : attempt.task && attempt.written ? (
        <Working attempt={attempt} task={attempt.task} written={attempt.written} />
      ) : attempt.onBreak ? (
        <OnBreak
          what="The task"
          breakSecondsLeft={attempt.breakSecondsLeft}
          secondsLeft={attempt.secondsLeft}
          onBack={(done) => router.post(`/cases/${attempt.id}/back`, {}, { onFinish: done })}
        />
      ) : attempt.paused ? (
        <Paused attempt={attempt} />
      ) : (
        <Over attempt={attempt} />
      )}
    </AppLayout>
  )
}
