import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import type Job from '#models/job'
import Project from '#models/project'
import ProjectEvent from '#models/project_event'
import ProjectPerson from '#models/project_person'
import type User from '#models/user'
import WorkCheck from '#models/work_check'
import WorkReview from '#models/work_review'
import WorkReviewAnswer from '#models/work_review_answer'
import WorkReviewer from '#models/work_reviewer'
import { calendarDate } from '#domain/availability'
import { addDays } from '#domain/projects'
import { inOrder } from '#domain/work_checks'
import { receivePieces } from '#services/work_check_service'

const CRITERIA = [
  { name: 'Every ship is marked', text: 'Also those that are cut off at the edge.' },
  { name: 'The right kind of ship', text: 'Cargo, ferry, tug or other, as in the instructions.' },
]
const PIECES = 40

/** By criterion. */
const REMARKS = [
  ['The tug behind the crane is missing.', 'Two small boats at the pier have no mark.'],
  [
    'The ferry on the left is marked as cargo. It has windows on three decks.',
    'The ship at the back is a tug and not a ferry.',
  ],
]

/**
 * A project that has been running for a month, with two people whose work is
 * checked. One review waits for each of candidate@example.com and
 * demo@example.com.
 */
export async function seedDemoWorkReviews(job: Job, demo: User, trx: TransactionClientContract) {
  const client = { client: trx }
  const project = await Project.create(
    {
      companyId: job.companyId,
      createdById: demo.id,
      title: 'Labels for harbour photos',
      description:
        'Marking the ships on photos of the harbour, for a model that counts them. From home, whenever you like, up to fifteen hours a week.',
      places: 4,
      startsOn: addDays(calendarDate(), -30),
      endsOn: addDays(calendarDate(), 60),
      skills: [],
      revision: 1,
    },
    client
  )
  const people: ProjectPerson[] = []
  for (const email of ['candidate@example.com', 'tom.okafor@example.com']) {
    const application = await Application.query(client)
      .where('job_id', job.id)
      .where('candidate_email', email)
      .firstOrFail()
    const person = await ProjectPerson.create(
      {
        projectId: project.id,
        candidateId: application.candidateId!,
        applicationId: application.id,
        status: 'placed',
        offers: 1,
        unanswered: 0,
        offeredById: demo.id,
      },
      client
    )
    const event = { projectId: project.id, personId: person.id }
    await ProjectEvent.create({ ...event, actorId: demo.id, kind: 'offered' }, client)
    await ProjectEvent.create({ ...event, kind: 'placed' }, client)
    people.push(person)
  }

  await WorkCheck.create(
    // The same draw in every copy of the demo data. A real one is random.
    { projectId: project.id, criteria: CRITERIA, share: 50, secondShare: 40, seed: 'demo' },
    client
  )
  await WorkReviewer.createMany(
    [
      ...people.map(({ id }) => ({ projectId: project.id, personId: id })),
      { projectId: project.id, userId: demo.id },
    ],
    client
  )
  const [casey, tom] = people
  const pieces = Array.from({ length: PIECES }, (_, index) =>
    people.map((person, at) => {
      const number = 1000 + index * people.length + at
      return {
        id: `photo-${number}`,
        placeId: person.id,
        title: `Photo ${number}`,
        text: `Harbour, camera ${1 + (index % 3)}\n${1 + (index % 4)} cargo, ${index % 2} ferry, ${index % 3} tug`,
        url: null,
      }
    })
  ).flat()
  await receivePieces(project.id, 'file', pieces, new Date(), trx)

  const reviews = await WorkReview.query(client)
    .whereHas('piece', (piece) => piece.where('project_id', project.id))
    .preload('piece')
    .orderBy('id')
  // The last one of each of the two stays open.
  const waiting = [
    reviews.findLast(({ reviewerPersonId }) => reviewerPersonId === casey.id),
    reviews.findLast(({ reviewerUserId }) => reviewerUserId === demo.id),
  ]
  const done = reviews.filter((review) => !waiting.includes(review))
  for (const [index, review] of done.entries()) {
    // Tom's work is less often in order, and the second look sometimes sees it otherwise.
    const every = review.piece.personId === tom.id ? 5 : 9
    const isWrong = (review.pieceId + (index % 7 === 0 ? 1 : 0)) % every === 0
    const wrong = index % CRITERIA.length
    const answers = CRITERIA.map((criterion, position) => ({
      reviewId: review.id,
      position,
      ...criterion,
      answer: isWrong && position === wrong ? ('not_met' as const) : ('met' as const),
      remark: isWrong && position === wrong ? REMARKS[position][index % 4 < 2 ? 0 : 1] : null,
    }))
    await WorkReviewAnswer.createMany(answers, client)
    const sentAt = DateTime.now().minus({ hours: 5 * (done.length - index) })
    review.useTransaction(trx)
    await review.merge({ sentAt, revision: 1, inOrder: inOrder(answers), toldAt: sentAt }).save()
  }
  const answered = done.find(
    ({ piece, inOrder: isFine }) => piece.personId === tom.id && isFine === false
  )
  await answered
    ?.merge({
      reply: 'You are right. I will zoom in on the edges from now on.',
      repliedAt: DateTime.now().minus({ hours: 3 }),
    })
    .save()
  for (const review of waiting) await review?.merge({ announcedAt: DateTime.now() }).save()
}
