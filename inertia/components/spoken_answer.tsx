import { router } from '@inertiajs/react'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button } from '~/components/ui'
import type { AnswerBox } from '~/components/interview_question'
import { Player, deleteRecording } from '~/components/kept_recordings'
import ReadAloud from '~/components/read_aloud'
import { PostFailed, postForm, postJson } from '~/lib/post_json'
import { canRecordHere, useRecorder } from '~/lib/use_recorder'
import { clockText } from '@domain/interview'
import {
  RECORDING_SECONDS_MAX,
  RECORDING_TYPES,
  addToAnswer,
  type RecordingState,
} from '@domain/recording'

export type Voice = {
  canRecord: boolean
  hasVoice: boolean
  recordings: Array<{
    id: number
    state: RecordingState
    problem: string | null
    text: string | null
    seconds: number
    url: string | null
  }>
}

/** For the explanation before the start. Whoever changes it raises INTERVIEW_TERMS. */
export const speakingFact = (company: string): [string, string] => [
  'If you would rather speak',
  `Where this site is set up for it, you can record an answer instead of typing it. The recording is sent to an AI model that writes it down, which may be run by another company. You correct the text, and only what you then send is your answer. The recording is deleted as soon as it is written down, or after about a day if that does not work. Only if you tick that it may be kept, the team of ${company} can listen to it once the interview is over, and hears what you really said; you can delete it at any time. Otherwise they get only the text. They are never told that you corrected it. You can type at every question. If you have a question read aloud, its text may go to such a model as well.`,
]

/** Which recordings are in the box already, so that a reload adds none twice. */
const taken = {
  read(key: string): string[] {
    try {
      return localStorage.getItem(key)?.split(',') ?? []
    } catch {
      return []
    }
  },
  add(key: string, id: number) {
    try {
      localStorage.setItem(key, [...taken.read(key), id].join(','))
    } catch {}
  },
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The buttons between a question and the box for its answer. */
export default function SpokenAnswer(props: {
  interviewId: number
  company: string
  question: { position: number; body: string }
  voice: Voice
  box: AnswerBox
}) {
  const { interviewId, question, voice } = props
  const [recording, setRecording] = useState(false)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <ReadAloud
          text={question.body}
          request={
            voice.hasVoice
              ? {
                  url: `/interviews/${interviewId}/speech`,
                  body: { question: question.position },
                }
              : null
          }
          silenced={recording}
        />
      </div>
      {voice.canRecord ? <Recorder {...props} onRecording={setRecording} /> : null}
    </div>
  )
}

/**
 * Records, sends and has the recording written down. What the server says
 * about the recordings decides what is shown, so a reload or a connection
 * that broke in the middle changes nothing: the text is picked up from there.
 */
function Recorder(props: {
  interviewId: number
  company: string
  question: { position: number }
  voice: Voice
  box: AnswerBox
  onRecording: (recording: boolean) => void
}) {
  const { interviewId, question, voice, box, onRecording } = props
  const url = `/interviews/${interviewId}/recordings`
  const takenKey = `interview-${interviewId}-${question.position}-taken`

  const [supported] = useState(() => canRecordHere(RECORDING_TYPES))
  const [keep, setKeep] = useState(false)
  const [working, setWorking] = useState<'sending' | 'writing' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /** Recorded, but the server does not have it. */
  const [unsent, setUnsent] = useState<Blob | null>(null)
  const seen = useRef(new Set<number>())
  const abort = useRef<AbortController | null>(null)
  /** The one a model is at, which the page has not heard of yet. */
  const current = useRef<number | null>(null)
  const timeUp = useRef(box.timeUp)
  timeUp.current = box.timeUp

  const recorder = useRecorder({
    constraints: { audio: true },
    types: RECORDING_TYPES,
    maxSeconds: RECORDING_SECONDS_MAX,
    bitsPerSecond: { audioBitsPerSecond: 32_000 },
    onRecorded: (blob) => void send(blob),
  })
  const active = recorder.state === 'recording'
  const running = voice.recordings.some((item) => item.state === 'running')
  const busy = working !== null || running

  // While this works, nothing is sent; when a model does, the clock stops too.
  useEffect(() => {
    onRecording(active)
    box.setBusy(active ? 'recording' : busy ? 'working' : null)
    return () => box.setBusy(null)
  }, [active, busy])

  useEffect(() => {
    if (box.timeUp && active) recorder.stop()
  }, [box.timeUp, active])

  // Text that arrived, by the answer to our request or by looking again.
  useEffect(() => {
    let answer = box.answer
    for (const item of voice.recordings) {
      if (item.state !== 'done' || item.text === null || seen.current.has(item.id)) continue
      seen.current.add(item.id)
      if (taken.read(takenKey).includes(String(item.id))) continue
      taken.add(takenKey, item.id)
      const { text } = item
      if (!text) {
        setNotice('No words were heard. Check your microphone, or type your answer.')
        continue
      }
      const added = addToAnswer(answer, text)
      answer = added.text
      setNotice(
        added.cut
          ? 'What you said is in the box, but it was too long and the end is missing.'
          : 'What you said is in the box now. Correct it where the program misheard, then send it.'
      )
    }
    if (answer !== box.answer) box.setAnswer(answer)
  }, [voice.recordings])

  // Somebody else is waiting for the model: another tab, or us before a reload.
  useEffect(() => {
    if (!running || working) return
    const timer = setInterval(() => router.reload({ only: ['interview'] }), 2000)
    return () => clearInterval(timer)
  }, [running, working])

  useEffect(() => () => abort.current?.abort(), [])

  /** Once the time is up there is nobody left to press "Try again". */
  async function insist<Result>(work: () => Promise<Result>, signal: AbortSignal) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await work()
      } catch (error) {
        const hopeless = error instanceof PostFailed && error.status < 500
        if (signal.aborted || hopeless || !timeUp.current || attempt >= 3) throw error
        await pause(2000)
      }
    }
  }

  async function send(blob: Blob) {
    const { signal } = (abort.current = new AbortController())
    setProblem(null)
    setNotice(null)
    setUnsent(null)
    setWorking('sending')
    current.current = null
    const form = new FormData()
    form.append('question', String(question.position))
    form.append('keep', String(keep))
    form.append('audio', blob, 'answer')
    let id: number
    try {
      const stored = await insist(() => postForm<{ id: number }>(url, form, signal), signal)
      id = stored.id
    } catch (error) {
      if (signal.aborted) return
      const refused = error instanceof PostFailed && error.status < 500 ? error.shown : null
      // What the server does not want will not get better by sending it again.
      if (!refused) setUnsent(blob)
      setProblem(refused ?? 'The recording could not be sent. It is still here.')
      return lookAgain(signal)
    }
    await writeDown(id)
  }

  async function writeDown(id: number) {
    const { signal } = (abort.current = new AbortController())
    setProblem(null)
    setNotice(null)
    setWorking('writing')
    current.current = id
    try {
      await insist(() => postJson(`${url}/${id}/text`, {}, signal), signal)
    } catch (error) {
      if (signal.aborted) return
      // Otherwise it may still be running, or done: the page finds out.
      if (error instanceof PostFailed && error.shown) setProblem(error.shown)
    }
    lookAgain(signal)
  }

  /** The text and the clock come from the server. */
  function lookAgain(signal: AbortSignal) {
    router.reload({
      only: ['interview'],
      onFinish: () => {
        if (signal.aborted) return
        current.current = null
        setWorking(null)
      },
    })
  }

  function giveUp() {
    abort.current?.abort()
    const id = current.current ?? voice.recordings.find((item) => item.state === 'running')?.id
    const done = () => {
      current.current = null
      setWorking(null)
      setProblem(null)
    }
    if (id) deleteRecording(interviewId, id, done)
    // It may have arrived already; then it is offered like any other.
    else router.reload({ only: ['interview'], onFinish: done })
  }

  const open = busy
    ? []
    : voice.recordings.filter((item) => item.state === 'failed' || item.state === 'waiting')
  const kept = voice.recordings.filter((item) => item.url && item.state === 'done')

  return (
    <div className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      {!supported ? (
        <p className="text-slate-600">
          You could speak your answer, but this browser cannot record. Please type it.
        </p>
      ) : active ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="danger" onClick={recorder.stop}>
            Stop and write it down
          </Button>
          <Button type="button" variant="link" onClick={recorder.cancel}>
            Throw it away
          </Button>
          <span role="timer" className="text-slate-700">
            Recording: {clockText(recorder.seconds)} of {clockText(RECORDING_SECONDS_MAX)}
          </span>
        </div>
      ) : busy ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-slate-700">
            {working === 'sending'
              ? 'Your recording is being sent…'
              : 'Your recording is being written down… The clock is stopped meanwhile.'}
          </p>
          <Button type="button" variant="link" onClick={giveUp}>
            Do not wait, I will type
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Button
            type="button"
            variant="secondary"
            disabled={recorder.state === 'asking'}
            onClick={() => {
              setProblem(null)
              setNotice(null)
              void recorder.start()
            }}
          >
            {recorder.state === 'asking' ? 'Waiting for the microphone…' : 'Record your answer'}
          </Button>
          <label className="flex items-start gap-2 text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={keep}
              onChange={(e) => setKeep(e.target.checked)}
            />
            <span>
              Keep the recording, so that the team of {props.company} can listen to it after the
              interview. Otherwise it is deleted as soon as it is written down.
            </span>
          </label>
        </div>
      )}

      {recorder.problem || problem ? (
        <Alert kind="error">
          {recorder.problem ?? problem} You can always type your answer.
          {unsent && !busy ? (
            <span className="mt-2 flex gap-4">
              <Button type="button" variant="link" onClick={() => void send(unsent)}>
                Send it again
              </Button>
              <Button
                type="button"
                variant="link"
                onClick={() => {
                  setUnsent(null)
                  setProblem(null)
                }}
              >
                Throw it away
              </Button>
            </span>
          ) : null}
        </Alert>
      ) : null}
      {open.map((item) => (
        <div key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-slate-700">
            A recording of {clockText(item.seconds)} is not written down yet.
            {item.problem && item.problem !== problem ? ` ${item.problem}` : ''}
          </span>
          <Button type="button" variant="link" onClick={() => void writeDown(item.id)}>
            {item.state === 'failed' ? 'Try again' : 'Write it down'}
          </Button>
          <Button
            type="button"
            variant="link"
            onClick={() => deleteRecording(interviewId, item.id)}
          >
            Delete it
          </Button>
        </div>
      ))}
      {kept.map((item) => (
        <div key={item.id} className="flex flex-wrap items-center gap-4">
          <Player url={item.url!} seconds={item.seconds} label="Your recording" />
          <Button
            type="button"
            variant="link"
            aria-label="Delete this recording"
            onClick={() => deleteRecording(interviewId, item.id)}
          >
            Delete
          </Button>
        </div>
      ))}
      <p role="status" className={notice ? 'text-slate-800' : 'sr-only'}>
        {notice}
      </p>
    </div>
  )
}
