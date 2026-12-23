import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ProjectPerson from '#models/project_person'
import type Project from '#models/project'
import WorkPiece from '#models/work_piece'
import WorkReview from '#models/work_review'
import WorkReviewAnswer from '#models/work_review_answer'
import { inOrder, reviewProblems, type Judged } from '#domain/work_checks'
import { findWorkCheck, lockForWork, reviewersOf } from '#services/work_check_service'

/** Writing a review, reading those about one's own work, and answering them. */

type Trx = TransactionClientContract

export class ReviewRefused extends Error {
  constructor(
    message: string,
    /** By the index of the criterion. */
    readonly problems: Map<number, string> = new Map()
  ) {
    super(message)
  }
}

/** Who reviews: somebody with a place, or a colleague of the company. */
export type As = { personId: number } | { userId: number }

/** The reviews somebody has, whether or not they are sent. */
export function reviewsOf(projectId: number, as: As, trx?: Trx) {
  const query = WorkReview.query({ client: trx }).whereIn(
    'piece_id',
    WorkPiece.query().where('project_id', projectId).select('id')
  )
  return 'personId' in as
    ? query.where('reviewer_person_id', as.personId)
    : query.where('reviewer_user_id', as.userId)
}

/** What waits for somebody. Empty from the moment they do not review any more. */
export async function openReviewsOf(project: Project, as: As) {
  if (!(await mayReview(project, as))) return []
  return reviewsOf(project.id, as)
    .whereNull('sent_at')
    .preload('piece')
    .orderBy('created_at')
    .orderBy('id')
}

async function mayReview(project: Project, as: As, trx?: Trx) {
  const reviewers = await reviewersOf(project, trx)
  return reviewers.some(({ personId, userId }) =>
    'personId' in as ? personId === as.personId : personId === null && userId === as.userId
  )
}

/** One of them to work on, or null: it is sent, somebody else has it, or it never was theirs. */
export async function findOpenReview(project: Project, as: As, id: unknown) {
  const open = await openReviewsOf(project, as)
  return open.find((review) => review.id === Number(id)) ?? null
}

/**
 * Sends a review. Nothing about it can be changed after, because its author may
 * have read it. `revision` is that of the criteria the page showed.
 */
export async function sendReview(
  project: Project,
  as: As,
  reviewId: number,
  data: { revision: number; answers: Judged[] }
): Promise<void> {
  await db.transaction(async (trx) => {
    const locked = await lockForWork(project.id, trx)
    const review = await reviewsOf(project.id, as, trx).where('id', reviewId).first()
    const gone = 'This review is not yours any more. Somebody else has it now.'
    if (!review) throw new ReviewRefused(gone)
    // The second of two clicks.
    if (review.sentAt) return
    if (!(await mayReview(locked, as, trx))) throw new ReviewRefused(gone)
    const check = (await findWorkCheck(project.id, trx))!
    if (check.revision !== data.revision) {
      throw new ReviewRefused(
        'The criteria have changed since you opened this page. Please read them and answer again.'
      )
    }
    const { criteria } = check
    const problems = reviewProblems(criteria, data.answers)
    if (problems.size) throw new ReviewRefused('Something is missing.', problems)

    const answers = criteria.map((criterion, position) => ({
      reviewId: review.id,
      position,
      ...criterion,
      answer: data.answers[position].answer,
      remark: data.answers[position].remark?.trim() || null,
    }))
    await WorkReviewAnswer.createMany(answers, { client: trx })
    review.useTransaction(trx)
    await review
      .merge({ sentAt: DateTime.now(), revision: check.revision, inOrder: inOrder(answers) })
      .save()
  })
}

/** The reviews of somebody's work that were sent, the newest first. */
export function reviewsAbout(personId: number, trx?: Trx) {
  return WorkReview.query({ client: trx })
    .whereIn('piece_id', WorkPiece.query().where('person_id', personId).select('id'))
    .whereNotNull('sent_at')
    .preload('piece')
    .preload('answers')
    .orderBy('sent_at', 'desc')
    .orderBy('id', 'desc')
}

/** How many there are, and how many of them the author has not answered. */
export async function countReviewsAbout(personId: number) {
  const { rows } = await db.rawQuery(
    `select count(*)::int as reviewed,
            (count(*) filter (where review.reply is null))::int as unanswered
     from work_reviews review join work_pieces piece on piece.id = review.piece_id
     where piece.person_id = ? and review.sent_at is not null`,
    [personId]
  )
  return rows[0] as { reviewed: number; unanswered: number }
}

/** What the author says to a review of their work: once, and not changed later. */
export async function answerReview(person: ProjectPerson, reviewId: number, text: string) {
  await db.transaction(async (trx) => {
    await lockForWork(person.projectId, trx)
    const review = await reviewsAbout(person.id, trx).where('id', reviewId).firstOrFail()
    // The second of two clicks.
    if (review.reply === text) return
    if (review.reply !== null) {
      throw new ReviewRefused('You have answered this already. It cannot be changed any more.')
    }
    review.useTransaction(trx)
    await review.merge({ reply: text, repliedAt: DateTime.now() }).save()
  })
}
