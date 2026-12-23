import type Project from '#models/project'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import WorkReview from '#models/work_review'
import WorkPiece from '#models/work_piece'
import { byName } from '#domain/work_checks'
import { peopleWith } from '#services/company_people'
import { findWorkCheck, reviewersOf } from '#services/work_check_service'
import {
  agreementIn,
  numbersOfCriteria,
  numbersOfPeople,
  progressOf,
} from '#services/work_check_numbers'
import {
  countReviewsAbout,
  openReviewsOf,
  reviewsAbout,
  reviewsOf,
  type As,
} from '#services/work_review_service'

const PER_PAGE = 20
const REPLIES_SHOWN = 10

const FORMER = 'Somebody who is not here any more'

const nameOf = ({ application, contactRequest }: ProjectPerson) =>
  application?.candidateName ?? contactRequest?.sharedName ?? 'Somebody'

/** What may be done with a link: shown, and opened by whoever clicks it. */
const pieceFor = ({ title, text, url, clearedAt }: WorkPiece) => ({
  title,
  text,
  url,
  isCleared: clearedAt !== null,
})

const answersOf = (review: WorkReview) =>
  review.answers.map(({ name, text, answer, remark }) => ({ name, text, answer, remark }))

/* ------------------------------------------------------------- for the team */

/** On the page of the project. */
export async function workCheckCard(project: Project, user: User) {
  const check = await findWorkCheck(project.id)
  if (!check) return null
  const { pieces, sent, open } = await progressOf(project.id)
  const mine = await openReviewsOf(project, { userId: user.id })
  return {
    share: check.share,
    pieces,
    sent,
    open,
    mine: mine.length,
  }
}

const projectFor = ({ id, title, state }: Project) => ({ id, title, state })

/**
 * Everybody who had a place and either still has it or sent something, by name.
 * The order must say nothing about the numbers.
 */
async function peopleIn(project: Project) {
  const people = await ProjectPerson.query()
    .where('project_id', project.id)
    .where((q) =>
      q
        .where('status', 'placed')
        .orWhereIn('id', WorkPiece.query().where('project_id', project.id).select('person_id'))
    )
    .preload('application')
    .preload('contactRequest')
  return byName(people.map((person) => ({ id: person.id, name: nameOf(person), person })))
}

export async function serializeWorkCheck(project: Project, user: User) {
  const check = await findWorkCheck(project.id)
  if (!check) return { project: projectFor(project), check: null }
  const [people, numbers, criteria, agreement, progress, reviewers, mine, replies] =
    await Promise.all([
      peopleIn(project),
      numbersOfPeople(project.id),
      numbersOfCriteria(project.id, check.criteria),
      agreementIn(project.id),
      progressOf(project.id),
      reviewersOf(project),
      openReviewsOf(project, { userId: user.id }),
      reviewsShownTo(project, user)
        .whereNotNull('reply')
        .orderBy('replied_at', 'desc')
        .orderBy('id', 'desc')
        .limit(REPLIES_SHOWN)
        .preload('piece', (piece) =>
          piece.preload('person', (person) =>
            person.preload('application').preload('contactRequest')
          )
        ),
    ])
  return {
    project: projectFor(project),
    check: { share: check.share, secondShare: check.secondShare, reviewers: reviewers.length },
    progress,
    agreement: agreement.text,
    people: people.map(({ id, name, person }) => ({
      id,
      name,
      hasLeft: person.status !== 'placed',
      numbers: numbers.get(id) ?? null,
    })),
    criteria,
    mine: mine.map(({ id, piece }) => ({ id, title: piece.title })),
    replies: replies.map((review) => ({
      id: review.id,
      personId: review.piece.personId,
      name: nameOf(review.piece.person),
      title: review.piece.title,
      reply: review.reply!,
      at: review.repliedAt!.toISO()!,
    })),
  }
}

/**
 * The reviews of a project that a colleague may read: not those of a piece they
 * still have to review themselves, or they would know what somebody else
 * thought of it, and whose it is.
 */
function reviewsShownTo(project: Project, user: User) {
  return WorkReview.query()
    .whereIn('piece_id', WorkPiece.query().where('project_id', project.id).select('id'))
    .whereNotIn('piece_id', stillToReview(project, user))
}

const stillToReview = (project: Project, user: User) =>
  reviewsOf(project.id, { userId: user.id }).whereNull('sent_at').select('piece_id')

export async function serializeSettings(project: Project) {
  const check = await findWorkCheck(project.id)
  const reviewers = await reviewersOf(project)
  const chosen = new Set(reviewers.map(({ key }) => key))
  const people = await peopleIn(project)
  const team = await peopleWith('projects.manage', project.companyId)
  return {
    project: projectFor(project),
    check: check && {
      criteria: check.criteria,
      share: check.share,
      secondShare: check.secondShare,
    },
    people: people
      .filter(({ person }) => person.status === 'placed')
      .map(({ id, name }) => ({ id, name, chosen: chosen.has(`p${id}`) })),
    colleagues: byName(team.map(({ id, fullName }) => ({ id, name: fullName }))).map((one) => ({
      ...one,
      chosen: chosen.has(`u${one.id}`),
    })),
  }
}

/** One person: the numbers, and what was said about their work. */
export async function serializePersonsWork(
  project: Project,
  person: ProjectPerson,
  user: User,
  page: number
) {
  const check = await findWorkCheck(project.id)
  const [numbers, criteria, agreement, reviews] = await Promise.all([
    numbersOfPeople(project.id, person.id),
    numbersOfCriteria(project.id, check?.criteria ?? [], person.id),
    agreementIn(project.id),
    reviewsAbout(person.id)
      .whereNotIn('piece_id', stillToReview(project, user))
      .preload('reviewerUser')
      .preload('reviewerPerson', (q) => q.preload('application').preload('contactRequest'))
      .paginate(page, PER_PAGE),
  ])
  return {
    project: projectFor(project),
    person: { id: person.id, name: nameOf(person), hasLeft: person.status !== 'placed' },
    numbers: numbers.get(person.id) ?? null,
    agreement: agreement.text,
    criteria,
    reviews: reviews.all().map((review) => ({
      id: review.id,
      externalId: review.piece.externalId,
      piece: pieceFor(review.piece),
      isSecond: review.slot === 2,
      sentAt: review.sentAt!.toISO()!,
      reviewer:
        review.reviewerUser?.fullName ??
        (review.reviewerPerson ? nameOf(review.reviewerPerson) : FORMER),
      answers: answersOf(review),
      reply: review.reply,
    })),
    meta: { currentPage: reviews.currentPage, lastPage: reviews.lastPage },
  }
}

/** For whoever has a place, with a number for each: what a file or a program names. */
export async function placesForFile(project: Project) {
  const people = await peopleIn(project)
  return people.map(({ id, name }) => ({ id, name }))
}

/* --------------------------------------------------------- for the reviewer */

/** Not whose work it is, not since when it is here, and not whether two look at it. */
export async function serializeOpenReview(project: Project, review: WorkReview) {
  const check = (await findWorkCheck(project.id))!
  return {
    project: { id: project.id, title: project.title },
    review: { id: review.id, piece: pieceFor(review.piece) },
    criteria: check.criteria,
    revision: check.revision,
  }
}

/* ----------------------------------------------- for somebody with a place */

/** Null when nothing is checked in this project, or nothing that concerns them. */
export async function ownWorkCard(person: ProjectPerson) {
  const check = await findWorkCheck(person.projectId)
  if (!check) return null
  const [first] = await WorkPiece.query().where('person_id', person.id).limit(1)
  if (person.status !== 'placed' && !first) return null
  const toReview = await openReviewsOf(person.project, { personId: person.id })
  return {
    share: check.share,
    ...(await countReviewsAbout(person.id)),
    toReview: toReview.length,
  }
}

/** Everything the company sees about their work, without who said it. */
export async function serializeOwnWork(person: ProjectPerson, page: number) {
  const { project } = person
  const check = (await findWorkCheck(project.id))!
  const as: As = { personId: person.id }
  const [numbers, criteria, agreement, reviews, waiting, reviewers] = await Promise.all([
    numbersOfPeople(project.id, person.id),
    numbersOfCriteria(project.id, check.criteria, person.id),
    agreementIn(project.id),
    reviewsAbout(person.id).paginate(page, PER_PAGE),
    openReviewsOf(project, as),
    reviewersOf(project),
  ])
  return {
    place: { id: person.id, title: project.title, company: project.company.name },
    share: check.share,
    secondShare: check.secondShare,
    isReviewer: reviewers.some(({ personId }) => personId === person.id),
    numbers: numbers.get(person.id) ?? null,
    agreement: agreement.text,
    criteria,
    toReview: waiting.map(({ id, piece }) => ({ id, title: piece.title })),
    reviews: reviews.all().map((review) => ({
      id: review.id,
      externalId: review.piece.externalId,
      piece: pieceFor(review.piece),
      // A day and no time, or it could tell who it was.
      day: review.sentAt!.toUTC().toISODate()!,
      answers: answersOf(review),
      reply: review.reply,
    })),
    meta: { currentPage: reviews.currentPage, lastPage: reviews.lastPage },
  }
}
