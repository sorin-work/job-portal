import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent, ReactNode } from 'react'
import StatusBadge from '~/components/status_badge'
import { Alert, Button, Card, Field, TextArea } from '~/components/ui'
import {
  ANSWERS,
  ANSWER_KEYS,
  TALK,
  WORK_LIMITS,
  type Answer,
  type Criterion,
  type Finding,
} from '@domain/work_checks'

/** Checking the work of a project: what stands on more than one page. */

export type Piece = { title: string; text: string | null; url: string | null; isCleared: boolean }

export type ReviewAnswer = Criterion & { answer: Answer; remark: string | null }

export type CriterionNumbers = Criterion & {
  isCurrent: boolean
  finding: Finding
  agreement: string
}

export type Numbers = Finding & { pieces: number }

/* --------------------------------------------------------------- the cards */

export type WorkCheckSummary = {
  share: number
  pieces: number
  sent: number
  open: number
  mine: number
}

/** On the page of a project, for the team. */
export function WorkCheckCard(props: { projectId: number; check: WorkCheckSummary | null }) {
  const { projectId, check } = props
  const url = `/employer/projects/${projectId}/work`
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Checking the work</h2>
      {check ? (
        <>
          <p className="text-sm text-slate-700">
            {check.pieces} {check.pieces === 1 ? 'piece' : 'pieces'} of work came in, {check.sent}{' '}
            {check.sent === 1 ? 'review is' : 'reviews are'} done and {check.open} open.
          </p>
          {check.mine > 0 ? (
            <p className="mt-1 text-sm font-medium">
              {check.mine === 1 ? 'One waits for you.' : `${check.mine} wait for you.`}
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-slate-700">
          Have a share of the work looked at by somebody else, with a list of criteria.
        </p>
      )}
      <Link
        href={check ? url : `${url}/settings`}
        className="mt-3 inline-block text-sm text-brand-700 underline"
      >
        {check ? 'Open the reviews' : 'Set it up'}
      </Link>
    </Card>
  )
}

export type OwnWorkSummary = {
  share: number
  reviewed: number
  unanswered: number
  toReview: number
}

/** On the page of a place, for whoever has it. */
export function OwnWorkCard(props: { placeId: number; check: OwnWorkSummary | null }) {
  const { placeId, check } = props
  if (!check) return null
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Your work in this project</h2>
      <p className="text-sm text-slate-700">
        {check.share < 100
          ? `Somebody else looks at a share of the work, about ${check.share}%, drawn by chance.`
          : 'Somebody else looks at the work.'}{' '}
        {check.reviewed === 0
          ? 'Nothing of yours was looked at yet.'
          : `There ${check.reviewed === 1 ? 'is 1 review' : `are ${check.reviewed} reviews`} of your work, ${
              check.unanswered || 'none'
            } without an answer from you.`}
      </p>
      {check.toReview > 0 ? (
        <p className="mt-1 text-sm font-medium">
          {check.toReview === 1
            ? 'One piece of work of somebody else waits for your review.'
            : `${check.toReview} pieces of work of others wait for your review.`}
        </p>
      ) : null}
      <Link
        href={`/project-places/${placeId}/work`}
        className="mt-3 inline-block text-sm text-brand-700 underline"
      >
        Read more
      </Link>
    </Card>
  )
}

/* ----------------------------------------------------------------- a piece */

/**
 * The address stands there in full, because a title could promise something
 * else. The other site does not learn which page it was opened from.
 */
export function PieceContent({ piece }: { piece: Piece }) {
  if (piece.isCleared) {
    return (
      <p className="text-sm text-slate-600">
        The text and the link were deleted because the piece is old.
      </p>
    )
  }
  return (
    <div className="space-y-3 text-sm">
      {piece.text ? (
        <p className="break-words whitespace-pre-wrap text-slate-800">{piece.text}</p>
      ) : null}
      {piece.url ? (
        <p className="break-all">
          <span className="text-slate-600">Opens another site: </span>
          <a
            href={piece.url}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            referrerPolicy="no-referrer"
            className="text-brand-700 underline"
          >
            {piece.url}
          </a>
        </p>
      ) : null}
    </div>
  )
}

const COLOURS: Record<Answer, string> = {
  met: 'accepted',
  not_met: 'pending',
  not_applicable: 'ended',
}

/** What a review says, with the criteria as they were worded then. */
export function ReviewAnswers({ answers }: { answers: ReviewAnswer[] }) {
  return (
    <ul className="space-y-3 text-sm">
      {answers.map(({ name, text, answer, remark }, index) => (
        <li key={index}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-words">{name}</span>
            <StatusBadge status={COLOURS[answer]} label={ANSWERS[answer]} />
          </div>
          {text ? <p className="text-xs break-words text-slate-500">{text}</p> : null}
          {remark ? (
            <p className="mt-1 break-words whitespace-pre-wrap text-slate-800">{remark}</p>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/** The piece, folded in below what was said about it. */
export function PieceDetails({ piece }: { piece: Piece }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-slate-700">The piece itself</summary>
      <div className="mt-2">
        <PieceContent piece={piece} />
      </div>
    </details>
  )
}

/* ------------------------------------------------------------- the numbers */

/** One person: a sentence, and if it is low another one. `mine` is for themselves. */
export function NumbersText(props: { numbers: Numbers | null; mine?: boolean }) {
  const { numbers, mine } = props
  if (!numbers) return <p className="text-sm text-slate-600">No work came in yet.</p>
  return (
    <div className="space-y-2 text-sm">
      <p>
        {numbers.pieces} {numbers.pieces === 1 ? 'piece' : 'pieces'} came in. {numbers.text}
      </p>
      {numbers.suggestsTalk && !mine ? <p className="font-medium">{TALK}</p> : null}
      {numbers.suggestsTalk && mine ? (
        <p>
          That is low, and the company sees the same sentence. Answer where you see it otherwise,
          and talk with them.
        </p>
      ) : null}
    </div>
  )
}

export function CriteriaNumbers({ criteria }: { criteria: CriterionNumbers[] }) {
  return (
    <ul className="space-y-4 text-sm">
      {criteria.map((one) => (
        <li key={`${one.name}\n${one.text}`}>
          <p className="font-medium break-words">
            {one.name}
            {one.isCurrent ? '' : ' (not asked in these words any more)'}
          </p>
          {one.text ? <p className="text-xs break-words text-slate-500">{one.text}</p> : null}
          <p>{one.finding.text}</p>
          <p className="text-slate-600">{one.agreement}</p>
        </li>
      ))}
    </ul>
  )
}

/* ---------------------------------------------------------- writing a review */

export type OpenReview = {
  project: { id: number; title: string }
  review: { id: number; piece: Piece }
  criteria: Criterion[]
  revision: number
  /** The page it was opened from, and below which it is sent. */
  back: string
}

type Draft = { answer: Answer | ''; remark: string }

export function ReviewForm(props: OpenReview & { children?: ReactNode }) {
  const { review, criteria, revision, back } = props
  const form = useForm<{ answers: Draft[] }>({
    answers: criteria.map(() => ({ answer: '', remark: '' })),
  })
  const errors = form.errors as Record<string, string>
  const change = (index: number, part: Partial<Draft>) =>
    form.setData(
      'answers',
      form.data.answers.map((one, at) => (at === index ? { ...one, ...part } : one))
    )

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      revision,
      answers: data.answers.map(({ answer, remark }) => ({
        answer: answer || undefined,
        remark: remark.trim() || undefined,
      })),
    }))
    form.post(`${back}/reviews/${review.id}`, { preserveScroll: true })
  }

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-3 font-semibold break-words">{review.piece.title}</h2>
        <PieceContent piece={review.piece} />
      </Card>
      <p className="text-sm text-slate-700">
        The app does not tell you whose work this is, and the person does not learn that the review
        is yours. If you know whose it is anyway, judge the work all the same.
      </p>
      {props.children}
      <form onSubmit={submit} className="space-y-6">
        {criteria.map((criterion, index) => {
          const draft = form.data.answers[index] ?? { answer: '', remark: '' }
          const name = `answers.${index}`
          return (
            <Card key={index}>
              <fieldset aria-describedby={errors[name] ? `${name}-error` : undefined}>
                <legend className="font-semibold break-words">{criterion.name}</legend>
                {criterion.text ? (
                  <p className="text-sm break-words text-slate-600">{criterion.text}</p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                  {ANSWER_KEYS.map((answer) => (
                    <label key={answer} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={name}
                        value={answer}
                        checked={draft.answer === answer}
                        onChange={() => change(index, { answer })}
                      />
                      {ANSWERS[answer]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="mt-3">
                <Field
                  label={draft.answer === 'not_met' ? 'Remark' : 'Remark (optional)'}
                  name={`remark-${index}`}
                  error={errors[name] ?? errors[`${name}.remark`]}
                  hint="Say what you see and what would be better. The person reads it as you write it."
                >
                  <TextArea
                    name={`remark-${index}`}
                    rows={3}
                    maxLength={WORK_LIMITS.remark}
                    value={draft.remark}
                    onChange={(event) => change(index, { remark: event.target.value })}
                  />
                </Field>
              </div>
            </Card>
          )
        })}
        {Object.keys(errors).length > 0 ? (
          <Alert kind="error">Not sent yet. Something is missing above.</Alert>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={form.processing}>Send the review</Button>
          <Button type="button" variant="secondary" onClick={() => router.visit(back)}>
            Not now
          </Button>
          <span className="text-sm text-slate-600">It cannot be changed after that.</span>
        </div>
      </form>
    </div>
  )
}
