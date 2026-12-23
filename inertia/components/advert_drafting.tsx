import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Card, Field, TextArea, cx } from '~/components/ui'
import { Refused, postJson } from '~/lib/post_json'
import {
  REMARK_KINDS,
  stillSays,
  type AdvertRemark,
  type CheckedAdvert,
} from '@domain/advert_check'
import { NOTES_LENGTH, type AdvertDraft } from '@domain/advert_draft'
import {
  DRAFT_FIELDS,
  offersFrom,
  takeDraft,
  type AdvertForm,
  type DraftField,
  type DraftOffer,
} from '@domain/advert_form'

/** A model can take minutes, so the wait shows that it is still going on. */
export function Waiting(props: { children: ReactNode }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="flex items-center gap-3 text-sm text-slate-700">
      <span
        aria-hidden="true"
        className="size-4 shrink-0 animate-spin rounded-full border-2 border-brand-600 border-t-transparent"
      />
      <span role="status">{props.children}</span>
      <span aria-hidden="true" className="ml-auto text-slate-500 tabular-nums">
        {seconds} s
      </span>
    </div>
  )
}

export function reasonOf(error: unknown) {
  return error instanceof Refused
    ? error.message
    : 'No answer arrived. Check your connection and try again.'
}

function sentenceList(items: string[]) {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]
}

const NOT_STATED = {
  salary: 'a salary with its currency and period',
  location: 'a location',
}

type DraftAnswer = { draft: AdvertDraft; descriptionHtml: string }

/**
 * Notes in, a filled form out. An empty form is filled at once; text that is
 * already there is replaced only where the employer ticks it.
 */
export function DraftFromNotes<Form extends AdvertForm>(props: {
  form: Form
  blank?: Form
  onTake: (form: Form) => void
}) {
  const [open, setOpen] = useState(props.blank !== undefined)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [answer, setAnswer] = useState<DraftAnswer | null>(null)
  const [taken, setTaken] = useState<{ fields: DraftField[]; draft: AdvertDraft } | null>(null)

  // The form goes on being edited while the model works.
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })

  function take(draft: AdvertDraft, fields: DraftField[]) {
    const { form, onTake } = latest.current
    onTake(takeDraft(form, draft, fields))
    setAnswer(null)
    setTaken({ fields, draft })
  }

  async function ask() {
    setBusy(true)
    setError(null)
    setAnswer(null)
    setTaken(null)
    try {
      const result = await postJson<DraftAnswer>('/employer/jobs/draft', { notes })
      const { form, blank } = latest.current
      const offers = offersFrom(form, result.draft, blank)
      if (offers.every((offer) => offer.current === null)) {
        take(
          result.draft,
          offers.map((offer) => offer.field)
        )
      } else setAnswer(result)
    } catch (problem) {
      setError(reasonOf(problem))
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Draft from notes
      </Button>
    )
  }

  const length = notes.trim().length
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-700">Draft from notes</h2>
        <p className="text-xs text-slate-500">
          An AI model turns a few lines into an advert that you can edit. Your notes and the company
          name are sent to it. Nothing is saved until you save the advert.
        </p>
      </div>
      <Field
        label="Notes"
        name="draftNotes"
        hint="What the job is, what matters, where, the salary. What you leave out becomes a gap for you to fill, such as [salary range]."
      >
        <TextArea
          name="draftNotes"
          rows={5}
          maxLength={NOTES_LENGTH.max}
          placeholder={
            'Backend developer for our booking platform\nTypeScript, PostgreSQL, three years or so\nLisbon, two days in the office\n50-65k EUR per year'
          }
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      {busy ? (
        <Waiting>
          Writing a draft. This can take a minute or more; you can go on working on the form.
        </Waiting>
      ) : (
        <Button type="button" onClick={ask} disabled={length < NOTES_LENGTH.min}>
          {answer || taken ? 'Write another draft' : 'Write a draft'}
        </Button>
      )}
      {error ? (
        <Alert kind="error">
          {error} Your notes are still here and the form is as you left it.
        </Alert>
      ) : null}
      {answer ? (
        <DraftChoice
          answer={answer}
          offers={offersFrom(props.form, answer.draft, props.blank)}
          onTake={(fields) => take(answer.draft, fields)}
          onDrop={() => setAnswer(null)}
        />
      ) : null}
      {taken ? <Taken {...taken} /> : null}
    </Card>
  )
}

function Taken({ fields, draft }: { fields: DraftField[]; draft: AdvertDraft }) {
  return (
    <Alert kind="success">
      {fields.length > 0
        ? `Put into the form: ${sentenceList(fields.map((field) => DRAFT_FIELDS[field]))}. Read it before you save the advert.`
        : 'The draft says nothing that the form does not have already.'}
      {draft.notStated.length > 0
        ? ` Your notes do not clearly state ${sentenceList(draft.notStated.map((fact) => NOT_STATED[fact]))}, so please fill that in yourself.`
        : null}
    </Alert>
  )
}

function DraftChoice(props: {
  answer: DraftAnswer
  offers: DraftOffer[]
  onTake: (fields: DraftField[]) => void
  onDrop: () => void
}) {
  const [ticked, setTicked] = useState<Partial<Record<DraftField, boolean>>>({})
  // Until somebody decides, only what replaces nothing is ticked, even when
  // the field was filled in after the draft arrived.
  const isTicked = ({ field, current, adds }: DraftOffer) =>
    ticked[field] ?? (current === null || adds)
  const chosen = props.offers.filter(isTicked).map((offer) => offer.field)

  return (
    <section aria-label="The draft" className="space-y-3 border-t border-slate-200 pt-4">
      <p role="status" className="text-sm text-slate-700">
        The draft is ready. The form already has content, so choose what to take over.
      </p>
      <ul className="space-y-3">
        {props.offers.map((offer) => (
          <li key={offer.field} className="rounded-md border border-slate-200 p-3 text-sm">
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={isTicked(offer)}
                onChange={(e) => setTicked({ ...ticked, [offer.field]: e.target.checked })}
              />
              {DRAFT_FIELDS[offer.field]}
              {offer.current !== null ? (
                <span className="font-normal text-slate-500">
                  {offer.adds ? 'added to what is there' : 'replaces what is there'}
                </span>
              ) : null}
            </label>
            {offer.field === 'description' ? (
              <div
                className="prose-job mt-2 max-h-96 space-y-3 overflow-y-auto rounded-md bg-slate-50 p-3 text-slate-800"
                tabIndex={0}
                role="region"
                aria-label="Drafted description"
                dangerouslySetInnerHTML={{ __html: props.answer.descriptionHtml }}
              />
            ) : (
              <p className="mt-1 whitespace-pre-line text-slate-800">{offer.suggested}</p>
            )}
            {offer.current !== null && offer.field !== 'description' && !offer.adds ? (
              <p className="mt-1 text-xs text-slate-500">Now: {offer.current}</p>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={chosen.length === 0} onClick={() => props.onTake(chosen)}>
          Put into the form
        </Button>
        <Button type="button" variant="secondary" onClick={props.onDrop}>
          Discard the draft
        </Button>
      </div>
    </section>
  )
}

type CheckAnswer = { remarks: AdvertRemark[]; dropped: number }

/** Advice on the text as it is in the form. It blocks nothing. */
export function CheckAdvert({ form }: { form: AdvertForm }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [answer, setAnswer] = useState<CheckAnswer | null>(null)

  const { title, description, questions } = useDeferredValue(form)
  const changed = useMemo(() => {
    const advert = toCheck({ title, description, questions })
    return (answer?.remarks ?? []).map((remark) => !stillSays(advert, remark.quote))
  }, [answer, title, description, questions])

  async function ask() {
    setBusy(true)
    setError(null)
    setAnswer(null)
    try {
      setAnswer(await postJson<CheckAnswer>('/employer/jobs/check', toCheck(form)))
    } catch (problem) {
      setError(reasonOf(problem))
    } finally {
      setBusy(false)
    }
  }

  const tooShort = form.description.trim().length < 30
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-700">Check this advert</h2>
        <p className="text-xs text-slate-500">
          An AI model looks for unclear requirements, long wish lists and wording that puts people
          off. The title, description and questions are sent to it. Its remarks are advice; you
          decide.
        </p>
      </div>
      {busy ? (
        <Waiting>Reading the advert. This can take a minute or more.</Waiting>
      ) : (
        <Button type="button" variant="secondary" onClick={ask} disabled={tooShort}>
          {answer ? 'Check again' : 'Check this advert'}
        </Button>
      )}
      {error ? <Alert kind="error">{error}</Alert> : null}
      {answer ? (
        <p role="status" className="text-sm text-slate-700">
          {answer.remarks.length > 0
            ? `${answer.remarks.length} ${answer.remarks.length === 1 ? 'remark' : 'remarks'}`
            : answer.dropped > 0
              ? 'The answer was not about sentences in this advert, so there is nothing to show. You can try again.'
              : 'No remarks.'}
        </p>
      ) : null}
      {answer && answer.remarks.length > 0 ? (
        <ul className="space-y-3">
          {answer.remarks.map((remark, index) => (
            <li
              key={index}
              className={cx(
                'space-y-1 rounded-md border border-slate-200 p-3 text-sm',
                changed[index] && 'bg-slate-50 text-slate-500'
              )}
            >
              <p className="font-medium">
                {REMARK_KINDS[remark.kind]}
                {changed[index] ? (
                  <span className="ml-2 font-normal">You have changed this sentence.</span>
                ) : null}
              </p>
              <blockquote className="border-l-4 border-slate-200 pl-3 break-words">
                {remark.quote}
              </blockquote>
              <p>{remark.comment}</p>
              {remark.suggestion ? <p>Suggestion: {remark.suggestion}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  )
}

function toCheck(form: Pick<AdvertForm, 'title' | 'description' | 'questions'>): CheckedAdvert {
  return {
    title: form.title,
    description: form.description,
    questions: form.questions.map((question) => question.prompt).filter((prompt) => prompt.trim()),
  }
}
