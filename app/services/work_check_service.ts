import { createHmac, randomBytes } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Project from '#models/project'
import ProjectPerson from '#models/project_person'
import WorkCheck from '#models/work_check'
import WorkPiece from '#models/work_piece'
import WorkReview from '#models/work_review'
import WorkReviewer from '#models/work_reviewer'
import { addDays, endOfDay } from '#domain/projects'
import {
  FEW,
  LATE_DAYS,
  LOTS,
  TEXT_KEPT_DAYS,
  WORK_LIMITS,
  both,
  chooseReviewer,
  drawsMissing,
  isDrawn,
  nothingYet,
  type Criterion,
  type Reviewer,
} from '#domain/work_checks'
import { peopleWith } from '#services/company_people'
import { lockProject } from '#services/project_places'

/**
 * Checking the work of a project: pieces come in, some are drawn, and each of
 * those is given to somebody who looks at it. Writing and answering a review is
 * in work_review_service.ts, the numbers are in work_check_numbers.ts.
 *
 * Everything that changes something holds the lock of the project's row, as
 * for places. Nothing in here reads or writes engagements, hours or money, and
 * nothing about those reads the tables of this feature; a test looks after it.
 */

type Trx = TransactionClientContract

/** Something that cannot be done now. `field` is what it is about. */
export class WorkRefused extends Error {
  constructor(
    readonly code: 'not_set_up' | 'over' | 'differs' | 'too_many' | 'wrong',
    message: string,
    readonly field: string | null = null
  ) {
    super(message)
  }
}

/**
 * The project with its lock. Colleagues who review come first, because accounts
 * are locked before projects everywhere: one that is being deleted would
 * otherwise wait for us while we wait for it.
 */
export async function lockForWork(projectId: number, trx: Trx, colleagues: number[] = []) {
  await trx
    .from('users')
    .where((q) =>
      q
        .whereIn('id', colleagues)
        .orWhereIn(
          'id',
          trx.from('work_reviewers').where('project_id', projectId).select('user_id')
        )
    )
    .orderBy('id')
    .forShare()
    .select('id')
  return lockProject(projectId, trx)
}

export function findWorkCheck(projectId: number, trx?: Trx) {
  return WorkCheck.query({ client: trx }).where('project_id', projectId).first()
}

/* --------------------------------------------------------------- settings */

export type WorkSettings = {
  criteria: Criterion[]
  share: number
  secondShare: number
  /** Ids of people of the project, and of accounts of the company. */
  people: number[]
  colleagues: number[]
}

/**
 * Saves what is checked and by whom. The shares count for pieces that come in
 * from now on: one that is there was drawn or not, and stays so.
 */
export async function saveWorkCheck(project: Project, data: WorkSettings) {
  const { criteria, share, secondShare } = data
  await db.transaction(async (trx) => {
    const locked = await lockForWork(project.id, trx, data.colleagues)
    const before = await findWorkCheck(project.id, trx)
    const isAnother = JSON.stringify(before?.criteria) !== JSON.stringify(criteria)
    const check = before ?? new WorkCheck()
    check.useTransaction(trx)
    await check
      .merge({
        projectId: project.id,
        seed: before?.seed ?? randomBytes(32).toString('hex'),
        criteria,
        share,
        secondShare,
        revision: (before?.revision ?? 0) + Number(isAnother),
      })
      .save()

    const people = await ProjectPerson.query({ client: trx })
      .where('project_id', project.id)
      .where('status', 'placed')
      .whereIn('id', data.people)
    const team = await peopleWith('projects.manage', project.companyId, trx)
    const wanted = [
      ...people.map(({ id }) => ({ personId: id, userId: null })),
      ...team
        .filter(({ id }) => data.colleagues.includes(id))
        .map(({ id }) => ({ personId: null, userId: id })),
    ]
    await WorkReviewer.query({ client: trx }).where('project_id', project.id).delete()
    await WorkReviewer.createMany(
      wanted.map((one) => ({ projectId: project.id, ...one })),
      { client: trx }
    )
    await tend(locked, trx, new Date())
  })
}

/** For the copy of a project: the same criteria, and nobody who reviews yet. */
export async function copyWorkCheck(fromId: number, toId: number, trx: Trx) {
  const check = await findWorkCheck(fromId, trx)
  if (!check) return
  const { criteria, share, secondShare } = check
  await WorkCheck.create(
    {
      projectId: toId,
      criteria,
      share,
      secondShare,
      revision: 1,
      seed: randomBytes(32).toString('hex'),
    },
    { client: trx }
  )
}

/** Everybody who can review now: with a place, or with the right to this page. */
export async function reviewersOf(project: Project, trx?: Trx): Promise<ActiveReviewer[]> {
  const rows = await WorkReviewer.query({ client: trx })
    .where('project_id', project.id)
    .orderBy('id')
  if (!rows.length) return []
  const people = await ProjectPerson.query({ client: trx })
    .where('project_id', project.id)
    .where('status', 'placed')
    .whereIn(
      'id',
      rows.flatMap(({ personId }) => personId ?? [])
    )
  const team = rows.some(({ userId }) => userId)
    ? await peopleWith('projects.manage', project.companyId, trx)
    : []
  const colleagues = new Set(rows.map(({ userId }) => userId))
  return [
    ...people.map(({ id, candidateId }) => ({
      key: keyOf(id, null),
      userId: candidateId,
      personId: id,
    })),
    ...team
      .filter(({ id }) => colleagues.has(id))
      .map(({ id }) => ({ key: keyOf(null, id), userId: id, personId: null })),
  ]
}

export type ActiveReviewer = Reviewer & { personId: number | null }

const keyOf = (personId: number | null, userId: number | null) =>
  personId === null ? `u${userId}` : `p${personId}`

/* ----------------------------------------------------------- pieces come in */

export type NewPiece = {
  id: string
  placeId?: number
  /** Instead of the place, for a system that knows applications. */
  applicationId?: number
  title: string
  text: string | null
  url: string | null
}

export type Received = Array<{ id: string; result: 'created' | 'unchanged' }>

/** The number a piece draws. The same for the same piece, whenever it comes. */
export function lotOf(seed: string, purpose: 'draw' | 'second', externalId: string) {
  const digest = createHmac('sha256', seed).update(`${purpose}\n${externalId}`).digest()
  // 48 bits over a million lots: no lot is noticeably more frequent than another.
  return digest.readUIntBE(0, 6) % LOTS
}

/**
 * Takes in all of these pieces, or none and says why. One that is there already
 * stays as it is, whether it comes a second later or at the same moment: the
 * lock of the project puts the two one after the other. `client` is for whoever
 * has a transaction already.
 */
export async function receivePieces(
  projectId: number,
  source: 'api' | 'file',
  incoming: NewPiece[],
  now = new Date(),
  client?: Trx
): Promise<Received> {
  const receive = async (trx: Trx) => {
    const project = await lockForWork(projectId, trx)
    const check = await findWorkCheck(projectId, trx)
    if (!check) {
      throw new WorkRefused(
        'not_set_up',
        'Nobody has said yet what is checked in this project. Set it up on its page first.'
      )
    }
    const personOf = await peopleFor(project, incoming, trx)
    const here = await WorkPiece.query({ client: trx })
      .where('project_id', projectId)
      .whereIn(
        'external_id',
        incoming.map(({ id }) => id)
      )
    const known = new Map(here.map((piece) => [piece.externalId, piece.fingerprint]))
    const received: Received = []
    const rows: object[] = []
    for (const [index, piece] of incoming.entries()) {
      const at = `pieces.${index}`
      const person = personOf(piece)
      if (!person) {
        const field = piece.placeId ? 'place_id' : 'application_id'
        throw new WorkRefused(
          'wrong',
          'Nobody has or had this place in the project',
          `${at}.${field}`
        )
      }
      const fingerprint = createHmac('sha256', check.seed)
        .update(JSON.stringify([person.id, piece.title, piece.text, piece.url]))
        .digest('hex')
      const before = known.get(piece.id)
      if (before && before !== fingerprint) {
        throw new WorkRefused(
          'differs',
          'There is a piece with this id and other content. What came in is not changed; give new work a new id',
          `${at}.id`
        )
      }
      received.push({ id: piece.id, result: before ? 'unchanged' : 'created' })
      if (before) continue
      known.set(piece.id, fingerprint)
      const lot = lotOf(check.seed, 'draw', piece.id)
      rows.push({
        project_id: projectId,
        person_id: person.id,
        external_id: piece.id,
        title: piece.title,
        text: piece.text,
        url: piece.url,
        fingerprint,
        source,
        lot,
        drawn: isDrawn(lot, check.share),
        second: isDrawn(lotOf(check.seed, 'second', piece.id), check.secondShare),
        created_at: now,
      })
    }
    if (!rows.length) return received

    const { endsOn } = project
    if (endsOn && now > endOfDay(addDays(endsOn, LATE_DAYS))) {
      throw new WorkRefused(
        'over',
        `The project was over more than ${LATE_DAYS} days ago, so no work comes in any more.`
      )
    }
    const today = await trx
      .from('work_pieces')
      .where('project_id', projectId)
      .where('created_at', '>', new Date(now.getTime() - 86_400_000))
      .count('* as total')
      .first()
    if (Number(today.total) + rows.length > WORK_LIMITS.day) {
      throw new WorkRefused(
        'too_many',
        `A project takes ${WORK_LIMITS.day} pieces within 24 hours. Send the rest later.`
      )
    }
    const added: Array<{ id: number; drawn: boolean; second: boolean }> = await trx
      .table('work_pieces')
      .returning(['id', 'drawn', 'second'])
      .multiInsert(rows)
    await openReviews(
      added.filter(({ drawn }) => drawn),
      trx
    )
    await tend(project, trx, now)
    return received
  }
  return client ? receive(client) : db.transaction(receive)
}

/**
 * Whose work it is: anybody who has a place, or had one. What somebody finished
 * before leaving may arrive after it.
 */
async function peopleFor(project: Project, pieces: NewPiece[], trx: Trx) {
  const people = await ProjectPerson.query({ client: trx })
    .where('project_id', project.id)
    .where((q) =>
      q
        .whereIn(
          'id',
          pieces.flatMap(({ placeId }) => placeId ?? [])
        )
        .orWhereIn(
          'application_id',
          pieces.flatMap(({ applicationId }) => applicationId ?? [])
        )
    )
    .where((q) =>
      q
        .where('status', 'placed')
        .orWhereExists((event) =>
          event
            .from('project_events')
            .whereColumn('project_events.person_id', 'project_people.id')
            .where('project_events.kind', 'placed')
        )
    )
  const byPlace = new Map(people.map((person) => [person.id, person]))
  const byApplication = new Map(people.map((person) => [person.applicationId, person]))
  return ({ placeId, applicationId }: NewPiece) =>
    placeId ? byPlace.get(placeId) : byApplication.get(applicationId!)
}

/* --------------------------------------------------- drawing and giving out */

/** An open review for each of these, or two. Nobody has them yet. */
async function openReviews(pieces: Array<{ id: number; second: boolean }>, trx: Trx) {
  const rows = pieces.flatMap(({ id, second }) =>
    (second ? [1, 2] : [1]).map((slot) => ({ id, slot }))
  )
  if (!rows.length) return
  await trx
    .table('work_reviews')
    .multiInsert(rows.map(({ id, slot }) => ({ piece_id: id, slot, created_at: new Date() })))
}

/** Whatever is due in a project. Needs its lock. Doing it again changes nothing. */
export async function tend(project: Project, trx: Trx, now: Date) {
  await clearOldTexts(project, trx, now)
  await drawMissing(project, trx, now)
  await giveOut(project, trx)
}

/** Work is kept for the review and not for good. Without its text nobody can review it. */
async function clearOldTexts(project: Project, trx: Trx, now: Date) {
  const old = () =>
    trx
      .from('work_pieces')
      .where('project_id', project.id)
      .whereNull('cleared_at')
      .where('created_at', '<', new Date(now.getTime() - TEXT_KEPT_DAYS * 86_400_000))
  await trx
    .from('work_reviews')
    .whereNull('sent_at')
    .whereIn('piece_id', old().select('id'))
    .delete()
  await old().update({ text: null, url: null, cleared_at: now })
}

/** Makes up for people of whose work chance drew next to nothing. */
async function drawMissing(project: Project, trx: Trx, now: Date) {
  const rows: Array<{
    person_id: number
    status: string
    pieces: string
    drawn: string
    last_at: Date
  }> = await trx
    .from('work_pieces')
    .join('project_people', 'project_people.id', 'work_pieces.person_id')
    .where('work_pieces.project_id', project.id)
    .groupBy('person_id', 'status')
    .havingRaw('count(*) filter (where drawn) < ?', [FEW])
    .orderBy('person_id')
    .select('person_id', 'status')
    .select(trx.raw('count(*) as pieces'))
    .select(trx.raw('count(*) filter (where drawn) as drawn'))
    .select(trx.raw('max(work_pieces.created_at) as last_at'))
  for (const row of rows) {
    const missing = drawsMissing(
      {
        pieces: Number(row.pieces),
        drawn: Number(row.drawn),
        lastAt: row.last_at,
        isOver: row.status !== 'placed' || project.state === 'over',
      },
      now
    )
    if (!missing) continue
    const next = await WorkPiece.query({ client: trx })
      .where('person_id', row.person_id)
      .where('drawn', false)
      .whereNull('cleared_at')
      .orderBy('lot')
      .orderBy('id')
      .limit(missing)
    if (!next.length) continue
    await trx
      .from('work_pieces')
      .whereIn(
        'id',
        next.map(({ id }) => id)
      )
      .update({ drawn: true })
    await openReviews(next, trx)
  }
}

/**
 * Takes open reviews from those who do not review any more, and gives whatever
 * has nobody to somebody. What finds no one waits: with one reviewer there is
 * nobody for their own work and for a second look.
 */
async function giveOut(project: Project, trx: Trx) {
  const reviewers = await reviewersOf(project, trx)
  const inProject = () => trx.from('work_pieces').where('project_id', project.id).select('id')
  const people = reviewers.flatMap(({ personId }) => personId ?? [])
  const colleagues = reviewers.flatMap(({ personId, userId }) => (personId === null ? userId : []))
  await trx
    .from('work_reviews')
    .whereNull('sent_at')
    .whereIn('piece_id', inProject())
    .where((q) =>
      q
        .where((one) =>
          one.whereNotNull('reviewer_person_id').whereNotIn('reviewer_person_id', people)
        )
        .orWhere((one) =>
          one.whereNotNull('reviewer_user_id').whereNotIn('reviewer_user_id', colleagues)
        )
    )
    .update({ reviewer_person_id: null, reviewer_user_id: null, announced_at: null })
  if (!reviewers.length) return

  const waiting = await WorkReview.query({ client: trx })
    .whereNull('sent_at')
    .whereNull('reviewer_person_id')
    .whereNull('reviewer_user_id')
    .whereIn('piece_id', inProject())
    .preload('piece', (piece) => piece.preload('person'))
    .orderBy('id')
  if (!waiting.length) return

  const past = await pastOf(project.id, trx)
  const ofThese = await WorkReview.query({ client: trx }).whereIn(
    'piece_id',
    waiting.map(({ pieceId }) => pieceId)
  )
  const others = new Map(ofThese.map((review) => [`${review.pieceId}/${review.slot}`, review]))
  const accounts = await accountsOf([...others.values()], trx)
  for (const review of waiting) {
    const other = others.get(`${review.pieceId}/${review.slot === 1 ? 2 : 1}`)
    const theirs = other && keyIfAny(other)
    const chosen = chooseReviewer(
      {
        authorId: review.piece.person.candidateId,
        other: theirs ? { key: theirs, userId: accounts.get(theirs) ?? 0 } : null,
      },
      reviewers,
      past
    )
    if (!chosen) continue
    const { key, userId, personId } = chosen as ActiveReviewer
    review.useTransaction(trx)
    await review
      .merge({ reviewerPersonId: personId, reviewerUserId: personId === null ? userId : null })
      .save()
    // The other review of the same piece may come next in this list.
    others.set(`${review.pieceId}/${review.slot}`, review)
    accounts.set(key, userId)
  }
}

const keyIfAny = ({ reviewerPersonId, reviewerUserId }: WorkReview) =>
  reviewerPersonId === null && reviewerUserId === null
    ? null
    : keyOf(reviewerPersonId, reviewerUserId)

/** The accounts behind the reviewers of these. */
async function accountsOf(reviews: WorkReview[], trx: Trx) {
  const people = await ProjectPerson.query({ client: trx }).whereIn(
    'id',
    reviews.flatMap(({ reviewerPersonId }) => reviewerPersonId ?? [])
  )
  return new Map([
    ...people.map((person) => [keyOf(person.id, null), person.candidateId] as const),
    ...reviews.flatMap(({ reviewerUserId: id }) => (id ? [[keyOf(null, id), id] as const] : [])),
  ])
}

/** Who looked at whose work so far, and with whom. */
async function pastOf(projectId: number, trx: Trx) {
  const past = nothingYet()
  const key = (alias: string) =>
    `coalesce('p' || ${alias}.reviewer_person_id, 'u' || ${alias}.reviewer_user_id)`
  const { rows } = await trx.rawQuery<{
    rows: Array<{ author: number; key: string; times: number; open: number; last: number }>
  }>(
    `select person.candidate_id as author, ${key('review')} as key, count(*)::int as times,
            (count(*) filter (where review.sent_at is null))::int as open, max(review.id) as last
     from work_reviews review
     join work_pieces piece on piece.id = review.piece_id
     join project_people person on person.id = piece.person_id
     where piece.project_id = ? and ${key('review')} is not null
     group by 1, 2 order by last`,
    [projectId]
  )
  for (const row of rows) {
    past.ofAuthor.set(both(row.author, row.key), row.times)
    past.open.set(row.key, (past.open.get(row.key) ?? 0) + row.open)
    past.last.set(row.author, row.key)
  }
  const pairs = await trx.rawQuery<{ rows: Array<{ a: string; b: string; times: number }> }>(
    `select ${key('one')} as a, ${key('two')} as b, count(*)::int as times
     from work_reviews one
     join work_reviews two on two.piece_id = one.piece_id and two.slot = 2
     join work_pieces piece on piece.id = one.piece_id
     where one.slot = 1 and piece.project_id = ?
       and ${key('one')} is not null and ${key('two')} is not null
     group by 1, 2`,
    [projectId]
  )
  for (const { a, b, times } of pairs.rows) {
    past.together.set(both(a, b), (past.together.get(both(a, b)) ?? 0) + times)
  }
  return past
}
