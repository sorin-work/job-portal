import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Project from '#models/project'
import ProjectPerson from '#models/project_person'
import WorkReviewsNotification, { type WorkReviewsNews } from '#mails/work_reviews_notification'
import { lockForWork, tend } from '#services/work_check_service'

/** The email about reviews goes to somebody once a day at most, for all of them. */
const HOURS_BETWEEN = 20

/**
 * For the scheduler: draws what is missing, gives open reviews to somebody
 * else when a reviewer has left, deletes old texts and tells people. Answers how
 * many emails that made.
 */
export async function tendWorkChecks(now = new Date()) {
  const rows = await db
    .from('work_checks')
    .whereExists((piece) =>
      piece
        .from('work_pieces')
        .leftJoin('work_reviews', 'work_reviews.piece_id', 'work_pieces.id')
        .whereColumn('work_pieces.project_id', 'work_checks.project_id')
        .where((q) =>
          q
            .whereNull('work_pieces.cleared_at')
            .orWhere((sent) => sent.whereNotNull('sent_at').whereNull('told_at'))
        )
    )
    .orderBy('project_id')
    .select('project_id')
  let told = 0
  for (const { project_id: id } of rows) {
    told += await db.transaction(async (trx) => {
      // Deleted since.
      if (!(await Project.query({ client: trx }).where('id', id).first())) return 0
      const project = await lockForWork(id, trx)
      await tend(project, trx, now)
      return tellPeople(project, trx, now)
    })
  }
  return told
}

/** Contractors who have something to review, and authors whose work was looked at. */
async function tellPeople(project: Project, trx: TransactionClientContract, now: Date) {
  const since = new Date(now.getTime() - HOURS_BETWEEN * 3_600_000)
  const reviews = () =>
    trx
      .from('work_reviews')
      .join('work_pieces', 'work_pieces.id', 'work_reviews.piece_id')
      .where('work_pieces.project_id', project.id)

  const tell = async (
    news: WorkReviewsNews,
    who: 'reviewer_person_id' | 'person_id',
    column: 'announced_at' | 'told_at'
  ) => {
    const untold = () => {
      const query = reviews().whereNotNull(who).whereNull(column)
      return news === 'to_review' ? query.whereNull('sent_at') : query.whereNotNull('sent_at')
    }
    const due = await untold()
      .whereNotIn(who, reviews().whereNotNull(who).where(column, '>', since).select(who))
      .distinct(who)
    const people = await ProjectPerson.query({ client: trx })
      .whereIn(
        'id',
        due.map((row) => row[who])
      )
      .preload('candidate')
      .orderBy('id')
    for (const person of people) {
      await trx
        .from('work_reviews')
        .whereIn('id', untold().where(who, person.id).select('work_reviews.id'))
        .update({ [column]: now })
      const message = new WorkReviewsNotification({ person, user: person.candidate, project, news })
      await mail.sendLater(message, { client: trx })
    }
    return people.length
  }

  return (
    (await tell('to_review', 'reviewer_person_id', 'announced_at')) +
    (await tell('reviewed', 'person_id', 'told_at'))
  )
}
