import { useEffect, useRef, type RefObject } from 'react'
import {
  afterEdit,
  afterLook,
  marksOfPaste,
  marksWithin,
  newRecording,
  readRecording,
  signalsFrom,
  type BrowserSignals,
  type Recording,
  type Span,
} from '@domain/answer_recording'
import {
  HOW_TO_READ_SIGNALS,
  NO_SIGNALS_AGREED,
  describeSignals,
  type AnswerSignals,
  type TeamSignals,
} from '@domain/interview_signals'

const PASTED = ['insertFromPaste', 'insertFromPasteAsQuotation', 'insertFromDrop', 'insertFromYank']

/**
 * Kept next to the draft and under its name, so that it survives a reload and
 * goes when the drafts of an interview that is over are cleared. It holds
 * places in the text and times, nothing of the text.
 */
const storageKey = (draftKey: string) => `${draftKey}-signals`

/** The server has the answer, so what was noted about it goes with the draft. */
export function forgetRecording(draftKey: string) {
  try {
    localStorage.removeItem(storageKey(draftKey))
  } catch {}
}

function load(draftKey: string, text: string): Recording | null {
  try {
    const stored = localStorage.getItem(storageKey(draftKey))
    if (stored) return readRecording(stored, text)
  } catch {}
  // A draft without a recording: nobody knows how it came about.
  return text ? null : newRecording(Date.now())
}

/**
 * Notes how the text in the box is written; see app/domain/answer_recording.ts
 * for what counts. Returns a function that gives the numbers for sending, or
 * null when nothing is known. Without a key it does nothing. It only listens:
 * a fault in here must not get in the way of writing or sending.
 */
export function useAnswerSignals(
  box: RefObject<HTMLTextAreaElement | null>,
  draftKey: string | undefined,
  question: string
): () => BrowserSignals | null {
  const numbers = useRef<() => BrowserSignals | null>(() => null)

  useEffect(() => {
    const field = box.current
    if (!draftKey || !field) return
    const found = load(draftKey, field.value)
    if (!found) return

    let recording = found
    let text = field.value
    let copied: { text: string; marks: Span[] } | null = null

    const keep = (next: Recording) => {
      if (next === recording) return
      recording = next
      try {
        localStorage.setItem(storageKey(draftKey), JSON.stringify(recording))
      } catch {}
    }
    const edited = (marks?: (added: string) => Span[]) => {
      if (field.value === text) return
      const change = { before: text, after: field.value, cursor: field.selectionEnd }
      text = field.value
      keep(afterEdit(recording, change, Date.now(), marks))
    }
    // The page itself may have put text into the box since the last key.
    const beforeInput = () => edited()
    const input = (event: Event) => {
      const pasted = PASTED.includes((event as InputEvent).inputType)
      edited(pasted ? (added) => marksOfPaste(added, { copied, question }) : undefined)
    }
    const take = () => {
      const { selectionStart, selectionEnd, value } = field
      if (selectionStart === selectionEnd) return
      copied = {
        text: value.slice(selectionStart, selectionEnd),
        marks: marksWithin(recording.pasted, selectionStart, selectionEnd),
      }
    }
    const look = () => {
      const inFront = document.visibilityState === 'visible' && document.hasFocus()
      keep(afterLook(recording, inFront, Date.now()))
    }

    // Written down at once: the time counts from here, also after a reload.
    keep({ ...recording })
    if (recording.leftAt !== null) look()
    field.addEventListener('beforeinput', beforeInput)
    field.addEventListener('input', input)
    for (const name of ['copy', 'cut', 'dragstart']) field.addEventListener(name, take)
    window.addEventListener('blur', look)
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    numbers.current = () => {
      try {
        edited()
        return signalsFrom(recording, field.value, Date.now())
      } catch {
        return null
      }
    }

    return () => {
      numbers.current = () => null
      field.removeEventListener('beforeinput', beforeInput)
      field.removeEventListener('input', input)
      for (const name of ['copy', 'cut', 'dragstart']) field.removeEventListener(name, take)
      window.removeEventListener('blur', look)
      window.removeEventListener('focus', look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [draftKey, question])

  return () => numbers.current()
}

/** The facts under one answer. The candidate sees the times as well. */
export function AnswerSignalsLine(props: {
  signals: AnswerSignals | TeamSignals | undefined
  answer: string | null
}) {
  if (!props.signals || props.answer === null) return null
  return (
    <dd className="mt-1 text-xs text-slate-500">
      How it was written: {describeSignals(props.signals, props.answer.length).join(' ')}
    </dd>
  )
}

/** Above the transcript: how to read these lines, or why there are none. */
export function SignalsForTeam({ records }: { records: boolean }) {
  return (
    <p className="mb-4 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
      {records ? HOW_TO_READ_SIGNALS : NO_SIGNALS_AGREED}
    </p>
  )
}
