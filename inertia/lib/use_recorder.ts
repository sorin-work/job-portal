import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * - `idle`: nothing is recorded; a finished recording was handed over
 * - `asking`: the browser asks whether the page may use the microphone
 * - `recording`: it runs, `seconds` says for how long
 */
export type RecorderState = 'idle' | 'asking' | 'recording'

export type RecorderOptions = {
  /** What to record, as for getUserMedia. */
  constraints: MediaStreamConstraints
  /** The first type this browser can write is used. */
  types: string[]
  maxSeconds: number
  bitsPerSecond?: Pick<MediaRecorderOptions, 'audioBitsPerSecond' | 'videoBitsPerSecond'>
  /** The whole recording, after `stop()` or when the time is up. */
  onRecorded: (recording: Blob) => void
}

/** Whether this browser and this address (https or localhost) allow it. */
export function canRecordHere(types: string[]) {
  return (
    typeof MediaRecorder !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    types.some((type) => MediaRecorder.isTypeSupported(type))
  )
}

function explain(error: unknown, constraints: MediaStreamConstraints) {
  const what = constraints.video ? 'camera or microphone' : 'microphone'
  const name = (error as Error | null)?.name
  if (name === 'NotAllowedError') {
    return 'Your browser did not allow it. You can change that next to the address of the page.'
  }
  if (name === 'NotFoundError') return `No ${what} was found.`
  if (name === 'NotReadableError') return `The ${what} is in use by another program.`
  return 'Recording does not work in this browser.'
}

/**
 * Records in the browser until `stop()` or the longest time. The microphone
 * is let go right after, and when the component goes, so that its light does
 * not stay on. `cancel()` throws away what was recorded.
 */
export function useRecorder(options: RecorderOptions) {
  const [state, setState] = useState<RecorderState>('idle')
  const [seconds, setSeconds] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  /** To show what is recorded while it is, which sound does not need. */
  const [stream, setStream] = useState<MediaStream | null>(null)
  const running = useRef<{ recorder: MediaRecorder; stream: MediaStream; keep: boolean } | null>(
    null
  )
  const latest = useRef(options)
  latest.current = options
  const gone = useRef(false)

  const end = useCallback((keep: boolean) => {
    const now = running.current
    if (!now) return
    now.keep = keep
    if (now.recorder.state !== 'inactive') now.recorder.stop()
  }, [])

  /**
   * Opens what the constraints ask for without recording it, so that people
   * can look at themselves first. Whoever calls this hands the stream to
   * `start()` or stops its tracks. Null when it did not work.
   */
  async function open() {
    if (state !== 'idle') return null
    const { constraints } = latest.current
    setProblem(null)
    setState('asking')
    let opened: MediaStream | null = null
    try {
      opened = await navigator.mediaDevices.getUserMedia(constraints)
    } catch (error) {
      if (!gone.current) setProblem(explain(error, constraints))
    }
    // The page was left while the browser asked.
    if (gone.current) {
      opened?.getTracks().forEach((track) => track.stop())
      return null
    }
    setState('idle')
    return opened
  }

  async function start(ready?: MediaStream) {
    if (state !== 'idle') return
    const { constraints, types, bitsPerSecond } = latest.current
    setProblem(null)
    setSeconds(0)
    setState('asking')
    let opened: MediaStream | null = null
    try {
      opened = ready ?? (await navigator.mediaDevices.getUserMedia(constraints))
      // The page was left while the browser asked.
      if (gone.current) return opened.getTracks().forEach((track) => track.stop())
      const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(opened, { mimeType, ...bitsPerSecond })
      const parts: Blob[] = []
      const run = { recorder, stream: opened, keep: true }
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) parts.push(event.data)
      }
      // Also when the microphone is unplugged: what is there counts.
      recorder.onstop = () => {
        run.stream.getTracks().forEach((track) => track.stop())
        if (running.current === run) running.current = null
        if (gone.current) return
        setState('idle')
        setStream(null)
        if (run.keep && parts.length) {
          latest.current.onRecorded(new Blob(parts, { type: recorder.mimeType }))
        }
      }
      running.current = run
      recorder.start(1000)
      setStream(opened)
      setState('recording')
    } catch (error) {
      opened?.getTracks().forEach((track) => track.stop())
      if (gone.current) return
      setProblem(explain(error, constraints))
      setState('idle')
    }
  }

  useEffect(() => {
    if (state !== 'recording') return
    const began = Date.now()
    const timer = setInterval(() => {
      const passed = (Date.now() - began) / 1000
      setSeconds(Math.floor(passed))
      if (passed >= latest.current.maxSeconds) end(true)
    }, 250)
    return () => clearInterval(timer)
  }, [state, end])

  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      end(false)
    }
  }, [end])

  return {
    state,
    seconds,
    problem,
    stream,
    open,
    start,
    stop: () => end(true),
    cancel: () => end(false),
  }
}
