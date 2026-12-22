import { router } from '@inertiajs/react'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button } from '~/components/ui'
import { sendVideo, type VideoUpload } from '~/lib/send_video'
import { canRecordHere, useRecorder } from '~/lib/use_recorder'
import { clockText } from '@domain/interview'
import { PartRefused } from '@domain/send_in_parts'
import { VIDEO_BITS, VIDEO_BYTES_MAX, VIDEO_CONSTRAINTS, VIDEO_TYPES } from '@domain/video_answer'

export const canRecordVideo = () => canRecordHere(VIDEO_TYPES)

const boxClass = 'aspect-[4/3] w-full max-w-md rounded-md bg-slate-900'

/** What the camera sees, mirrored the way people know themselves. Without sound. */
function Live({ stream }: { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (video.current) video.current.srcObject = stream
  }, [stream])
  return (
    <video
      ref={video}
      autoPlay
      muted
      playsInline
      aria-label="Your camera"
      className={`${boxClass} -scale-x-100`}
    />
  )
}

/** Plays from memory: nothing has left the computer yet. */
function Taken({ video }: { video: Blob }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const made = URL.createObjectURL(video)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [video])
  return url ? (
    <video controls playsInline src={url} aria-label="Your new recording" className={boxClass} />
  ) : null
}

/**
 * From turning on the camera to an answer the server has: look at yourself,
 * record, look at the recording, do it again or use it. It is sent in parts,
 * and what did not get through stays here for another try.
 */
export default function VideoRecorder(props: {
  requestId: number
  question: number
  seconds: number
  /** The server has it. */
  onDone: () => void
  onCancel: () => void
}) {
  const [camera, setCamera] = useState<MediaStream | null>(null)
  const [taken, setTaken] = useState<Blob | null>(null)
  const [sending, setSending] = useState<{ share: number; waiting: boolean } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const upload = useRef<VideoUpload | null>(null)
  const abort = useRef<AbortController | null>(null)
  const open = useRef<MediaStream | null>(null)

  const recorder = useRecorder({
    constraints: VIDEO_CONSTRAINTS,
    types: VIDEO_TYPES,
    maxSeconds: props.seconds,
    bitsPerSecond: VIDEO_BITS,
    onRecorded: (video) => {
      if (video.size > VIDEO_BYTES_MAX) {
        return setProblem('This recording became too large. Please make a shorter one.')
      }
      setTaken(video)
    },
  })
  const recording = recorder.state === 'recording'

  function hold(stream: MediaStream | null) {
    open.current = stream
    setCamera(stream)
  }

  /** Thrown away here means that what arrived of it goes as well. */
  function discard() {
    const started = upload.current?.started
    upload.current = null
    setTaken(null)
    if (started) {
      router.delete(`/video-answers/${props.requestId}/answers/${started.id}`, {
        preserveScroll: true,
      })
    }
  }

  async function turnOn() {
    setProblem(null)
    discard()
    hold(await recorder.open())
  }

  // The camera was asked for by the click that brought us here.
  useEffect(() => {
    void turnOn()
    return () => {
      abort.current?.abort()
      open.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const unsent = recording || taken !== null
  useEffect(() => {
    if (!unsent) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsent])

  function start() {
    if (!camera) return
    setProblem(null)
    // It stops the camera itself from here on.
    hold(null)
    void recorder.start(camera)
  }

  async function send() {
    if (!taken) return
    const { signal } = (abort.current = new AbortController())
    upload.current ??= { video: taken, question: props.question, started: null }
    setProblem(null)
    setSending({ share: 0, waiting: false })
    try {
      await sendVideo(
        `/video-answers/${props.requestId}/uploads`,
        upload.current,
        signal,
        (share, waiting) => setSending({ share, waiting })
      )
      if (!signal.aborted) props.onDone()
    } catch (error) {
      if (signal.aborted) return
      setSending(null)
      setProblem(
        error instanceof PartRefused
          ? error.message
          : 'The connection is gone. Your recording is still here, and what was sent so far is not lost.'
      )
    }
  }

  const live = recorder.stream ?? camera
  return (
    <div className="space-y-3">
      {live ? <Live stream={live} /> : taken ? <Taken video={taken} /> : null}

      {recording ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="danger" onClick={recorder.stop}>
            Stop
          </Button>
          <Button
            type="button"
            variant="link"
            onClick={() => {
              recorder.cancel()
              props.onCancel()
            }}
          >
            Throw it away
          </Button>
          <span role="timer" className="text-sm text-slate-700">
            Recording: {clockText(recorder.seconds)} of {clockText(props.seconds)}
          </span>
        </div>
      ) : camera ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={start}>
            Start recording
          </Button>
          <Button type="button" variant="link" onClick={props.onCancel}>
            Turn the camera off
          </Button>
          <span className="text-sm text-slate-500">
            Nothing is recorded yet. Up to {clockText(props.seconds)}.
          </span>
        </div>
      ) : sending ? (
        <div className="space-y-2">
          <progress
            className="w-full max-w-md"
            max={100}
            value={Math.floor(sending.share * 100)}
            aria-label="Sent so far"
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <p role="status" className="text-slate-700">
              {sending.waiting
                ? 'The connection is gone. This goes on by itself when it is back.'
                : sending.share < 1
                  ? 'Your recording is being saved…'
                  : 'Nearly done…'}
            </p>
            <Button
              type="button"
              variant="link"
              onClick={() => {
                abort.current?.abort()
                setSending(null)
              }}
            >
              Stop
            </Button>
          </div>
        </div>
      ) : taken ? (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">
            Only you have this so far. If you use it, it is saved on this site. The company sees it
            when you send all your answers.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={() => void send()}>
              {problem ? 'Try again' : 'Use this recording'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void turnOn()}>
              Record again
            </Button>
            <Button
              type="button"
              variant="link"
              onClick={() => {
                discard()
                props.onCancel()
              }}
            >
              Throw it away
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={recorder.state === 'asking'}
            onClick={() => void turnOn()}
          >
            {recorder.state === 'asking' ? 'Waiting for the camera…' : 'Turn on the camera'}
          </Button>
          <Button type="button" variant="link" onClick={props.onCancel}>
            Leave it
          </Button>
        </div>
      )}

      {recorder.problem || problem ? (
        <Alert kind="error">{recorder.problem ?? problem} You can also answer in writing.</Alert>
      ) : null}
    </div>
  )
}
