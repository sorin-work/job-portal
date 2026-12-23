import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import Pagination from '~/components/pagination'
import {
  CriteriaNumbers,
  NumbersText,
  PieceDetails,
  ReviewAnswers,
  type CriterionNumbers,
  type Numbers,
  type Piece,
  type ReviewAnswer,
} from '~/components/work_checks'
import { Button, Card, Field, TextArea } from '~/components/ui'
import { formatCalendarDate } from '@domain/availability'
import { FEW, ONLY_FOR_A_TALK, TEXT_KEPT_DAYS, WORK_LIMITS } from '@domain/work_checks'

type Review = {
  id: number
  externalId: string
  piece: Piece
  day: string
  answers: ReviewAnswer[]
  reply: string | null
}

type Props = {
  place: { id: number; title: string; company: string }
  share: number
  secondShare: number
  isReviewer: boolean
  numbers: Numbers | null
  agreement: string
  criteria: CriterionNumbers[]
  toReview: Array<{ id: number; title: string }>
  reviews: Review[]
  meta: { currentPage: number; lastPage: number }
}

function Reply({ url, review }: { url: string; review: Review }) {
  const form = useForm({ reply: '' })
  if (review.reply !== null) {
    return (
      <div className="border-t border-slate-100 pt-3 text-sm">
        <p className="font-medium">Your answer</p>
        <p className="break-words whitespace-pre-wrap">{review.reply}</p>
      </div>
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!confirm('Send this answer? You can answer once, and it cannot be changed.')) return
    form.post(`${url}/remarks/${review.id}/answer`, { preserveScroll: true })
  }

  return (
    <details className="border-t border-slate-100 pt-3 text-sm">
      <summary className="cursor-pointer text-slate-700">Answer this review</summary>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <Field
          label="Your answer (once)"
          name={`reply-${review.id}`}
          error={form.errors.reply}
          hint="The company reads it next to the remarks."
        >
          <TextArea
            name={`reply-${review.id}`}
            rows={3}
            maxLength={WORK_LIMITS.reply}
            value={form.data.reply}
            onChange={(event) => form.setData('reply', event.target.value)}
          />
        </Field>
        <Button variant="secondary" disabled={form.processing || !form.data.reply.trim()}>
          Send the answer
        </Button>
      </form>
    </details>
  )
}

export default function ProjectWork(props: Props) {
  const { place, toReview, reviews, meta } = props
  const url = `/project-places/${place.id}/work`
  return (
    <AppLayout title={`Work: ${place.title}`}>
      <Link href={`/project-places/${place.id}`} className="text-sm text-brand-700 hover:underline">
        {place.title}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">Work in this project</h1>
      <div className="space-y-6">
        {props.isReviewer ? (
          <Card>
            <h2 className="mb-2 font-semibold">For you to review ({toReview.length})</h2>
            <p className="mb-3 text-sm text-slate-700">
              {place.company} has asked you to look at work of others. Reviewing is work: if you
              work by the hour, enter the time for it{' '}
              <Link href="/work" className="text-brand-700 underline">
                like any other
              </Link>
              . The company sees which reviews are yours; the person whose work it is does not.
            </p>
            {toReview.length === 0 ? (
              <p className="text-sm text-slate-600">Nothing waits for you.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {toReview.map((one) => (
                  <li key={one.id}>
                    <Link
                      href={`${url}/reviews/${one.id}`}
                      className="break-words text-brand-700 underline"
                    >
                      {one.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}

        <Card className="space-y-3">
          <h2 className="font-semibold">Your own work</h2>
          <NumbersText numbers={props.numbers} mine />
          {props.numbers ? <p className="text-sm text-slate-600">{props.agreement}</p> : null}
          <p className="text-sm text-slate-700">{ONLY_FOR_A_TALK}</p>
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-700">How this works</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
              <li>
                {place.company} sends work of the project here. {props.share}% of it is drawn by
                chance when it comes in, and nobody can draw again. Of everybody at least {FEW}{' '}
                pieces are looked at, or all if there are fewer. Neither you nor the reviewer is
                told what was drawn before the review is done.
              </li>
              <li>
                A colleague at {place.company} or somebody else with a place in the project looks at
                it. The app does not tell them that it is yours, and does not tell you who it was.
                Of {props.secondShare}% of the drawn pieces a second person makes a review as well.
              </li>
              <li>The company sees the same numbers and remarks as you, and your answers.</li>
              <li>
                The text and the link of a piece are deleted after {TEXT_KEPT_DAYS} days. What was
                said about it stays until you delete your account.
              </li>
            </ul>
          </details>
        </Card>

        <Card>
          <h2 className="mb-3 font-semibold">What reviewers look at</h2>
          <CriteriaNumbers criteria={props.criteria} />
        </Card>

        <section>
          <h2 className="mb-3 text-lg font-semibold">What was said about your work</h2>
          {reviews.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing of yours was looked at yet.</p>
          ) : (
            <ul className="space-y-4">
              {reviews.map((review) => (
                <li key={review.id}>
                  <Card className="space-y-3">
                    <div>
                      <h3 className="font-semibold break-words">{review.piece.title}</h3>
                      <p className="text-xs break-words text-slate-500">
                        {review.externalId}, reviewed on {formatCalendarDate(review.day)}
                      </p>
                    </div>
                    <ReviewAnswers answers={review.answers} />
                    <PieceDetails piece={review.piece} />
                    <Reply url={url} review={review} />
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <Pagination {...meta} href={(page) => `${url}?page=${page}`} />
        </section>
      </div>
    </AppLayout>
  )
}
