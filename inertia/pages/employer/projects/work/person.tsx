import { Link } from '@inertiajs/react'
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
import { Card } from '~/components/ui'
import { ONLY_FOR_A_TALK } from '@domain/work_checks'

type Props = {
  project: { id: number; title: string }
  person: { id: number; name: string; hasLeft: boolean }
  numbers: Numbers | null
  agreement: string
  criteria: CriterionNumbers[]
  reviews: Array<{
    id: number
    externalId: string
    piece: Piece
    isSecond: boolean
    sentAt: string
    reviewer: string
    answers: ReviewAnswer[]
    reply: string | null
  }>
  meta: { currentPage: number; lastPage: number }
}

export default function WorkOfPerson(props: Props) {
  const { project, person, reviews, meta } = props
  const url = `/employer/projects/${project.id}/work`
  return (
    <AppLayout title={`${person.name}: ${project.title}`}>
      <Link href={url} className="text-sm text-brand-700 hover:underline">
        Checking the work: {project.title}
      </Link>
      <h1 className="text-2xl font-semibold break-words">{person.name}</h1>
      {person.hasLeft ? (
        <p className="text-slate-600">Has no place in the project any more.</p>
      ) : null}
      <div className="mt-6 space-y-6">
        <Card className="space-y-3">
          <h2 className="font-semibold">All reviewed work</h2>
          <NumbersText numbers={props.numbers} />
          {props.numbers ? <p className="text-sm text-slate-600">{props.agreement}</p> : null}
          <p className="text-sm text-slate-600">{ONLY_FOR_A_TALK}</p>
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">By criterion</h2>
          <CriteriaNumbers criteria={props.criteria} />
        </Card>
        <section>
          <h2 className="text-lg font-semibold">Reviews</h2>
          <p className="mb-3 text-sm text-slate-600">
            {person.name} reads the same, without the name of the reviewer. A piece that you still
            have to review yourself is left out here.
          </p>
          {reviews.length === 0 ? (
            <p className="text-sm text-slate-600">There are none to show.</p>
          ) : (
            <ul className="space-y-4">
              {reviews.map((review) => (
                <li key={review.id}>
                  <Card className="space-y-3">
                    <div>
                      <h3 className="font-semibold break-words">{review.piece.title}</h3>
                      <p className="text-xs break-words text-slate-500">
                        {review.externalId}, {review.isSecond ? 'second review' : 'reviewed'} by{' '}
                        {review.reviewer} on {new Date(review.sentAt).toLocaleDateString()}
                      </p>
                    </div>
                    <ReviewAnswers answers={review.answers} />
                    <PieceDetails piece={review.piece} />
                    <div className="border-t border-slate-100 pt-3 text-sm">
                      {review.reply === null ? (
                        <p className="text-slate-600">No answer from {person.name}.</p>
                      ) : (
                        <>
                          <p className="font-medium">What {person.name} says to it</p>
                          <p className="break-words whitespace-pre-wrap">{review.reply}</p>
                        </>
                      )}
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <Pagination {...meta} href={(page) => `${url}/people/${person.id}?page=${page}`} />
        </section>
      </div>
    </AppLayout>
  )
}
