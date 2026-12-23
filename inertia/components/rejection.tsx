import { useForm } from '@inertiajs/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Waiting, reasonOf } from '~/components/advert_drafting'
import { Alert, Button, Card, Field, Select, TextArea, cx } from '~/components/ui'
import { postJson } from '~/lib/post_json'
import type { PageProps } from '~/types'
import {
  DRAFT_REMARKS,
  REJECTION_LIMITS,
  REJECTION_REASONS,
  reasonText,
  stillThere,
  type DraftRemark,
} from '@domain/rejection'

type Said = { reason: string | null; message: string | null }

export type TeamRejections = {
  told: Array<Said & { id: number; by: string; at: string; current: boolean }>
  /** Whose AI model writes a draft, or null without one. */
  draftsBy: 'company' | 'site' | null
}

type Note = { id: number; body: string; author: string; at: string }

type Applicant = {
  id: number
  name: string
  anonymised: boolean
  moves: string[]
  notes: Note[]
}

/** What a model wrote and what to look at in it. */
type Draft = { text: string; remarks: DraftRemark[] }

type Kept = { reason: string; message: string; draft: Draft | null }
const NOTHING: Kept = { reason: '', message: '', draft: null }

/**
 * What was typed, for this tab only: signing in again after a long break
 * must not cost it, and a shared computer should not have it tomorrow.
 */
const kept = {
  read(id: number): Kept {
    try {
      return { ...NOTHING, ...JSON.parse(sessionStorage.getItem(`rejection:${id}`) ?? '{}') }
    } catch {
      return NOTHING
    }
  },
  write(id: number, value: Kept) {
    try {
      if (value.reason || value.message) {
        sessionStorage.setItem(`rejection:${id}`, JSON.stringify(value))
      } else sessionStorage.removeItem(`rejection:${id}`)
    } catch {}
  },
}

/**
 * Saying no. Two clicks or two times Enter, as with a question in between,
 * and room to say why for whoever wants to.
 */
export function RejectApplicant(props: { application: Applicant; rejections: TeamRejections }) {
  const { application, rejections } = props
  const { id, name, anonymised } = application
  const [start] = useState(() => kept.read(id))
  const [open, setOpen] = useState(start.reason !== '' || start.message !== '')
  const [draft, setDraft] = useState(start.draft)
  const form = useForm({
    status: 'rejected',
    reason: start.reason,
    message: start.message,
    confirmed: false,
  })
  const opener = useRef<HTMLButtonElement>(null)
  const send = useRef<HTMLButtonElement>(null)
  const { reason, message } = form.data
  const asDrafted = draft !== null && message.trim() === draft.text.trim()

  useEffect(() => kept.write(id, { reason, message, draft }), [id, reason, message, draft])

  function show() {
    setOpen(true)
    requestAnimationFrame(() => send.current?.focus())
  }

  function hide() {
    setOpen(false)
    requestAnimationFrame(() => opener.current?.focus())
  }

  function clear() {
    form.setData({ status: 'rejected', reason: '', message: '', confirmed: false })
    form.clearErrors()
    setDraft(null)
    setOpen(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/applications/${id}/status`, {
      preserveScroll: true,
      // A refusal comes back as a page as well, with the reason at the top.
      onSuccess: (page) => {
        if (!(page.props as unknown as PageProps).flash.error) clear()
      },
    })
  }

  if (!application.moves.includes('rejected')) {
    // A colleague was quicker, or the candidate withdrew.
    if (!message) return null
    return (
      <Card className="space-y-3">
        <h2 className="font-semibold">Not sent</h2>
        <p className="text-sm text-slate-600">
          This application cannot be rejected as it stands now, so {name} did not get your text.
        </p>
        <TextArea aria-label="Your text" rows={5} readOnly value={message} />
        <Button type="button" variant="secondary" onClick={clear}>
          Discard the text
        </Button>
      </Card>
    )
  }

  return (
    <Card>
      <h2 className="mb-3 font-semibold">Say no</h2>
      <Button
        ref={opener}
        type="button"
        variant="danger"
        aria-expanded={open}
        aria-controls="rejection-form"
        onClick={open ? hide : show}
      >
        Reject
      </Button>
      {open ? (
        <form
          id="rejection-form"
          aria-label={`Reject ${name}`}
          className="mt-4 space-y-4"
          onSubmit={submit}
          onKeyDown={(event) => {
            if (event.key === 'Escape') hide()
            // Enter on a tick box would send the form, and with it the no.
            const box = event.target instanceof HTMLInputElement
            if (event.key === 'Enter' && box) event.preventDefault()
          }}
        >
          <p id="rejection-note" className="text-sm text-slate-600">
            {anonymised
              ? 'The account is deleted, so nobody gets an email.'
              : `${name} gets an email. A reason and a text are up to you; without them it only says that you will not take the application further.`}
          </p>
          {anonymised ? null : (
            <>
              <Field
                label="Reason (optional)"
                name="rejection-reason"
                error={form.errors.reason}
                // The list is too narrow for a whole sentence.
                hint={reasonText(reason)}
              >
                <Select
                  name="rejection-reason"
                  value={reason}
                  onChange={(event) => form.setData('reason', event.target.value)}
                  aria-describedby={form.errors.reason ? 'rejection-reason-error' : undefined}
                >
                  <option value="">None</option>
                  {Object.entries(REJECTION_REASONS).map(([key, text]) => (
                    <option key={key} value={key}>
                      {text}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="In your words (optional)"
                name="rejection-message"
                error={form.errors.message}
                hint={`${name} reads this as you write it. Something they can learn from, about the job and not the person: nothing about age, family, health or origin.`}
              >
                <TextArea
                  name="rejection-message"
                  rows={6}
                  maxLength={REJECTION_LIMITS.message}
                  value={message}
                  onChange={(event) => {
                    form.setData('message', event.target.value)
                    form.clearErrors('message', 'confirmed')
                  }}
                  aria-describedby={form.errors.message ? 'rejection-message-error' : undefined}
                />
              </Field>
              {draft && message.trim() ? <Remarks draft={draft} message={message} /> : null}
              {message.trim() && (asDrafted || form.errors.confirmed) ? (
                <div>
                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      required
                      checked={form.data.confirmed}
                      onChange={(event) => form.setData('confirmed', event.target.checked)}
                      aria-describedby={
                        form.errors.confirmed ? 'rejection-confirmed-error' : undefined
                      }
                    />
                    <span>
                      I have read this draft. It is true, and {name} may read it as it stands.
                    </span>
                  </label>
                  {form.errors.confirmed ? (
                    <p id="rejection-confirmed-error" className="mt-1 text-sm text-red-700">
                      {form.errors.confirmed}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {rejections.draftsBy && application.notes.length > 0 ? (
                <DraftFromNotes
                  application={application}
                  draftsBy={rejections.draftsBy}
                  reason={reason}
                  message={message}
                  onTake={(taken) => {
                    setDraft(taken)
                    form.setData((data) => ({ ...data, message: taken.text, confirmed: false }))
                  }}
                />
              ) : null}
            </>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              ref={send}
              variant="danger"
              disabled={form.processing}
              aria-describedby="rejection-note"
              // Enter held down on "Reject" must not go through this one, too.
              onKeyDown={(event) => {
                if (event.repeat) event.preventDefault()
              }}
            >
              {anonymised ? 'Reject the application' : 'Reject and send the email'}
            </Button>
            <Button type="button" variant="secondary" onClick={hide}>
              Not now
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  )
}

/** What to look at in a draft, as long as it is in the text. It blocks nothing. */
function Remarks({ draft, message }: { draft: Draft; message: string }) {
  const remarks = draft.remarks.filter((remark) => stillThere(message, remark))
  return (
    <div role="status" className="space-y-2 text-sm">
      <p className="text-slate-700">
        {remarks.length > 0
          ? 'An AI model wrote this draft. Please look at these places first:'
          : 'An AI model wrote this draft. Compare it with your notes: it can be wrong.'}
      </p>
      {remarks.length > 0 ? (
        <ul className="space-y-2">
          {remarks.map((remark) => (
            <li
              key={`${remark.kind} ${remark.quote}`}
              className="rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900"
            >
              <span className="font-medium">{DRAFT_REMARKS[remark.kind]}:</span>{' '}
              <q className="break-words">{remark.quote}</q>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function DraftFromNotes(props: {
  application: Applicant
  draftsBy: 'company' | 'site'
  reason: string
  message: string
  onTake: (draft: Draft) => void
}) {
  const { application, draftsBy } = props
  const [open, setOpen] = useState(false)
  const [ticked, setTicked] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nothing, setNothing] = useState(false)
  const [offered, setOffered] = useState<Draft | null>(null)

  // Somebody may go on typing while the model works.
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })

  // A draft that arrives after the form was closed or sent is not wanted.
  const waiting = useRef<AbortController | null>(null)
  useEffect(() => () => waiting.current?.abort(), [])

  // Without those that were deleted meanwhile.
  const chosen = application.notes.map((note) => note.id).filter((id) => ticked.includes(id))
  const full = chosen.length >= REJECTION_LIMITS.notes

  async function ask() {
    const { signal } = (waiting.current = new AbortController())
    setBusy(true)
    setError(null)
    setNothing(false)
    setOffered(null)
    try {
      const { text, remarks } = await postJson<{ text: string | null; remarks: DraftRemark[] }>(
        `/employer/applications/${application.id}/rejection-draft`,
        { notes: chosen, reason: props.reason || null },
        signal
      )
      if (signal.aborted) return
      if (!text) setNothing(true)
      else if (latest.current.message.trim()) setOffered({ text, remarks })
      else latest.current.onTake({ text, remarks })
    } catch (problem) {
      if (!signal.aborted) setError(reasonOf(problem))
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  if (!open) {
    return (
      <Button type="button" variant="link" onClick={() => setOpen(true)}>
        Have a draft written from notes
      </Button>
    )
  }

  return (
    <fieldset className="space-y-3 rounded-md border border-slate-200 p-3 text-sm">
      <legend className="px-1 font-medium">A draft from notes</legend>
      <p className="text-slate-600">
        This sends the advert, the notes you tick and the reason above to{' '}
        {draftsBy === 'company'
          ? 'the AI model your company has set up, and so to whoever runs it.'
          : 'the AI model this site uses, which another company may run.'}{' '}
        Names of {application.name} and of your colleagues are taken out where we recognise them.
        Nothing else is sent: no other note, rating, score or CV. Tick only what {application.name}{' '}
        may get to know, because the draft can give it away.
      </p>
      <ul className="max-h-72 space-y-2 overflow-y-auto">
        {application.notes.map((note) => (
          <li key={note.id}>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={ticked.includes(note.id)}
                disabled={full && !ticked.includes(note.id)}
                onChange={(event) =>
                  setTicked(
                    event.target.checked
                      ? [...ticked, note.id]
                      : ticked.filter((other) => other !== note.id)
                  )
                }
              />
              <span className="min-w-0">
                <span className="block break-words whitespace-pre-line">{note.body}</span>
                <span className="block text-xs text-slate-500">
                  {note.author}, {new Date(note.at).toLocaleDateString()}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {busy ? (
        <Waiting>Writing a draft. This can take a minute; you can go on writing.</Waiting>
      ) : (
        <Button
          type="button"
          variant="secondary"
          disabled={chosen.length === 0}
          onClick={() => void ask()}
        >
          {chosen.length === 0
            ? 'Tick a note first'
            : `Write a draft from ${chosen.length} ${chosen.length === 1 ? 'note' : 'notes'}`}
        </Button>
      )}
      {error ? <Alert kind="error">{error}</Alert> : null}
      {nothing ? (
        <Alert kind="info">
          The AI model found nothing in these notes that can be said to an applicant.
        </Alert>
      ) : null}
      {offered ? (
        <section aria-label="The draft" className="space-y-2 border-t border-slate-200 pt-3">
          <p role="status">The draft is ready. You have written something yourself meanwhile.</p>
          <p className="rounded-md bg-slate-50 p-2 whitespace-pre-line">{offered.text}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                props.onTake(offered)
                setOffered(null)
              }}
            >
              Replace my text
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOffered(null)}>
              Keep my text
            </Button>
          </div>
        </section>
      ) : null}
    </fieldset>
  )
}

function Words({ reason, message }: Said) {
  return (
    <div className="space-y-2 text-sm text-slate-800">
      {reason ? <p>{reason}</p> : null}
      {message ? <p className="break-words whitespace-pre-line">{message}</p> : null}
    </div>
  )
}

/** For the team: what this applicant was told, every time. */
export function ToldApplicant({ name, told }: { name: string; told: TeamRejections['told'] }) {
  if (told.length === 0) return null
  return (
    <Card>
      <h2 className="mb-3 font-semibold">What you told {name}</h2>
      <ul className="space-y-4">
        {told.map((said) => (
          <li key={said.id} className={cx(!said.current && 'text-slate-500')}>
            <Words {...said} />
            <p className="mt-1 text-xs text-slate-500">
              {said.by}, {new Date(said.at).toLocaleString()}
              {said.current ? null : '. The application was reopened after this.'}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** For the candidate: what came with the no. */
export function RejectionNote(props: { company: string; rejection: Said | null }) {
  if (!props.rejection) return null
  return (
    <Card>
      <h2 className="mb-2 font-semibold">What {props.company} says about its decision</h2>
      <Words {...props.rejection} />
    </Card>
  )
}
