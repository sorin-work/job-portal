import { useEffect, useRef, useState } from 'react'
import { PostFailed, postJson } from '~/lib/post_json'
import { draftToShow, type FormContent } from '@domain/interview_kit'

/** A draft as the server has it. */
export type StoredDraft = { content: FormContent; version: number; savedFrom: string | null }

type KeptDraft = { base: number; tab: string; content: FormContent }

/**
 * - `saved`: the server has everything
 * - `waiting`: typed, and saved in a moment
 * - `offline`: a save did not work, the next try comes by itself
 * - `signed_out`: the same, because somebody has to sign in first
 * - `changed`: another page saved the form as well, the writer has to choose
 * - `over`: it cannot be saved any more, `problem` says why
 */
export type SaveState = 'saved' | 'waiting' | 'offline' | 'signed_out' | 'changed' | 'over'

const AFTER_LAST_KEY_MS = 2000
const AT_THE_LATEST_MS = 10_000
const RETRY_MS = [3000, 6000, 12_000, 30_000]
const GIVE_UP_AFTER_MS = 15_000

/** What was typed, in this browser, until the server has confirmed it. */
const kept = {
  read(key: string): KeptDraft | null {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null')
      return value?.content?.answers ? value : null
    } catch {
      return null
    }
  },
  write(key: string, draft: KeptDraft) {
    try {
      localStorage.setItem(key, JSON.stringify(draft))
    } catch {}
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key)
    } catch {}
  },
}

export const draftKey = (formId: number) => `interview-form-${formId}`
export const forgetDraft = (formId: number) => kept.remove(draftKey(formId))

/** Works without https as well, where randomUUID() is missing. */
const newTab = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')

/** The session ran out: the answer is a refusal, or the page to sign in. */
const isSignedOut = (error: unknown) =>
  error instanceof SyntaxError || (error instanceof PostFailed && [401, 403].includes(error.status))

/**
 * Keeps a form safe while somebody talks and types. Every key goes into this
 * browser at once and to the server in a moment. What was kept here and not
 * confirmed is put back when the page is opened again.
 */
export function useDraft(url: string, formId: number, stored: StoredDraft) {
  const key = draftKey(formId)
  const [begin] = useState(() => {
    const found = kept.read(key)
    const fits = found?.content.answers.length === stored.content.answers.length
    const mine = fits ? found : null
    return { mine, show: draftToShow(stored, mine), tab: newTab() }
  })
  const useMine = begin.show !== 'stored'
  const [content, setContent] = useState(useMine ? begin.mine!.content : stored.content)
  const [state, setState] = useState<SaveState>(
    ({ stored: 'saved', kept: 'waiting', ask: 'changed' } as const)[begin.show]
  )
  const [other, setOther] = useState<StoredDraft | null>(begin.show === 'ask' ? stored : null)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  // The timers and requests outlive a render, so they read this.
  const now = useRef({
    content,
    base: stored.version,
    version: stored.version,
    unsaved: useMine,
    since: 0,
    fails: 0,
    stopped: begin.show === 'ask',
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    running: null as Promise<void> | null,
  }).current

  const keep = () => kept.write(key, { base: now.base, tab: begin.tab, content: now.content })

  const post = (path: string) => {
    now.version = Math.max(now.version, now.base) + 1
    const sent = { base: now.base, version: now.version, tab: begin.tab, content: now.content }
    return postJson(`${url}/${path}`, sent, AbortSignal.timeout(GIVE_UP_AFTER_MS))
  }

  function later(ms: number) {
    clearTimeout(now.timer)
    if (!now.stopped) now.timer = setTimeout(() => void save(), ms)
  }

  function stop() {
    now.stopped = true
    clearTimeout(now.timer)
  }

  /** True when the error ends saving until somebody does something. */
  function ended(error: unknown) {
    if (!(error instanceof PostFailed) || ![404, 409, 422].includes(error.status)) return false
    const newer = (error.details as { stored?: StoredDraft } | null)?.stored
    stop()
    setOther(newer ?? null)
    setState(newer ? 'changed' : 'over')
    setProblem(error.shown ?? 'This form is not here any more.')
    return true
  }

  function save(): Promise<void> {
    if (now.running) return now.running
    if (!now.unsaved || now.stopped) return Promise.resolve()
    const { content: sent } = now
    now.running = post('save')
      .then(() => {
        now.base = now.version
        now.fails = 0
        now.since = 0
        now.unsaved = now.content !== sent
        setSavedAt(new Date())
        if (now.unsaved) {
          keep()
          later(AFTER_LAST_KEY_MS)
        } else {
          kept.remove(key)
          setState('saved')
        }
      })
      .catch((error: unknown) => {
        if (ended(error)) return
        setState(isSignedOut(error) ? 'signed_out' : 'offline')
        later(RETRY_MS[Math.min(now.fails++, RETRY_MS.length - 1)])
      })
      .finally(() => {
        now.running = null
      })
    return now.running
  }

  function change(next: FormContent) {
    now.content = next
    now.unsaved = true
    setContent(next)
    keep()
    if (now.stopped) return
    now.since ||= Date.now()
    // While the connection is gone the retries go at their own pace.
    if (now.fails) return
    setState('waiting')
    later(Math.min(AFTER_LAST_KEY_MS, Math.max(0, now.since + AT_THE_LATEST_MS - Date.now())))
  }

  /** After `changed`: this text goes over the other one, or the other way round. */
  function choose(which: 'mine' | 'other') {
    if (!other) return
    now.base = other.version
    now.stopped = false
    now.fails = 0
    setOther(null)
    setProblem(null)
    if (which === 'mine') {
      change(now.content)
      return
    }
    now.content = other.content
    now.unsaved = false
    now.since = 0
    kept.remove(key)
    setContent(other.content)
    setState('saved')
  }

  /** Null when it was sent, otherwise what went wrong. Nothing is lost then. */
  async function send(): Promise<string | null> {
    clearTimeout(now.timer)
    await now.running
    if (now.stopped) return problem ?? 'Choose first which version you want to keep.'
    try {
      await post('send')
      stop()
      now.unsaved = false
      kept.remove(key)
      return null
    } catch (error) {
      now.unsaved = true
      keep()
      if (error instanceof PostFailed && error.status !== 422 && ended(error)) return error.shown
      later(AFTER_LAST_KEY_MS)
      if (isSignedOut(error)) {
        setState('signed_out')
        return 'You are signed out. Sign in on another tab and press the button again.'
      }
      return error instanceof PostFailed && error.shown
        ? error.shown
        : 'It could not be sent, probably because of the connection. Your text is still here. Try again in a moment.'
    }
  }

  useEffect(() => {
    if (now.unsaved) later(0)
    const soon = () => void save()
    const hidden = () => document.visibilityState === 'hidden' && soon()
    window.addEventListener('online', soon)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('online', soon)
      document.removeEventListener('visibilitychange', hidden)
      clearTimeout(now.timer)
      // Going to another page of the app: this request still gets through.
      soon()
    }
  }, [])

  const atRisk = state !== 'saved' && state !== 'waiting'
  useEffect(() => {
    if (!atRisk) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [atRisk])

  return {
    content,
    change,
    state,
    other,
    choose,
    send,
    savedAt,
    problem,
    /** Before the draft is deleted, so that nothing saves it again. */
    discard: () => {
      stop()
      now.unsaved = false
      kept.remove(key)
    },
    putBack: begin.show === 'kept',
  }
}
