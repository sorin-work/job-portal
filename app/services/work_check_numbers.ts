import db from '@adonisjs/lucid/services/db'
import {
  codeOf,
  describeAgreement,
  describeShare,
  type Answer,
  type Criterion,
  type Finding,
  type Pair,
} from '#domain/work_checks'

/**
 * What the reviews of a project say, in words. A piece counts once, by its first
 * review: a second one would count work double that happened to be looked at
 * twice. It is there to see whether two people agree.
 *
 * What leaves this file are sentences and numbers of pieces. Below the least
 * number of pieces the share itself is not in there either.
 */

export type PersonNumbers = Finding & { pieces: number }

type Row = { person_id: number; pieces: number; reviewed: number; good: number }

/** By the id of the person's place. Whoever has sent nothing yet is missing. */
export async function numbersOfPeople(projectId: number, only?: number) {
  const { rows } = await db.rawQuery<{ rows: Row[] }>(
    `select piece.person_id, count(*)::int as pieces,
            (count(*) filter (where review.in_order is not null))::int as reviewed,
            (count(*) filter (where review.in_order))::int as good
     from work_pieces piece
     left join work_reviews review
       on review.piece_id = piece.id and review.slot = 1 and review.sent_at is not null
     where piece.project_id = ? and (?::int is null or piece.person_id = ?)
     group by piece.person_id`,
    [projectId, only ?? null, only ?? null]
  )
  return new Map(
    rows.map((row): [number, PersonNumbers] => [
      row.person_id,
      {
        pieces: row.pieces,
        ...describeShare(
          { good: row.good, total: row.reviewed },
          { all: row.reviewed === row.pieces }
        ),
      },
    ])
  )
}

export type CriterionNumbers = Criterion & {
  /** False for a criterion, or a wording of it, that is not asked any more. */
  isCurrent: boolean
  finding: Finding
  /** How often two reviewers said the same about it, in the whole project. */
  agreement: string
}

/**
 * Per criterion as it was worded when it was answered, for a project or for one
 * person in it. Those asked now come first and in their order.
 */
export async function numbersOfCriteria(
  projectId: number,
  current: Criterion[],
  only?: number
): Promise<CriterionNumbers[]> {
  const { rows } = await db.rawQuery<{
    rows: Array<Criterion & { good: number; total: number; last: number }>
  }>(
    `select answer.name, answer.text, max(review.id) as last,
            (count(*) filter (where answer.answer <> 'not_applicable'))::int as total,
            (count(*) filter (where answer.answer = 'met'))::int as good
     from work_review_answers answer
     join work_reviews review on review.id = answer.review_id and review.slot = 1
     join work_pieces piece on piece.id = review.piece_id
     where piece.project_id = ? and (?::int is null or piece.person_id = ?)
     group by answer.name, answer.text
     order by last desc, answer.name`,
    [projectId, only ?? null, only ?? null]
  )
  const pairs = await pairsOfCriteria(projectId)
  const counted = new Map(rows.map((row) => [wordsOf(row), row]))
  const numbersOf = (criterion: Criterion, isCurrent: boolean): CriterionNumbers => {
    const key = wordsOf(criterion)
    const { good, total } = counted.get(key) ?? { good: 0, total: 0 }
    return {
      name: criterion.name,
      text: criterion.text,
      isCurrent,
      finding: describeShare({ good, total }, { criterion: true }),
      agreement: describeAgreement(pairs.get(key) ?? []).text,
    }
  }
  const asked = new Set(current.map(wordsOf))
  return [
    ...current.map((criterion) => numbersOf(criterion, true)),
    ...rows.filter((row) => !asked.has(wordsOf(row))).map((row) => numbersOf(row, false)),
  ]
}

const wordsOf = ({ name, text }: Criterion) => `${name}\n${text}`

/** Pieces two people looked at, criterion by criterion with the same words. */
async function pairsOfCriteria(projectId: number) {
  const { rows } = await db.rawQuery<{
    rows: Array<Criterion & { first: Answer; second: Answer }>
  }>(
    `select a.name, a.text, a.answer as first, b.answer as second
     from work_pieces piece
     join work_reviews one on one.piece_id = piece.id and one.slot = 1
     join work_reviews two on two.piece_id = piece.id and two.slot = 2
     join work_review_answers a on a.review_id = one.id
     join work_review_answers b
       on b.review_id = two.id and b.name = a.name and b.text = a.text
     where piece.project_id = ?`,
    [projectId]
  )
  const pairs = new Map<string, Pair[]>()
  for (const row of rows) {
    const list = pairs.get(wordsOf(row)) ?? []
    list.push([codeOf(row.first), codeOf(row.second)])
    pairs.set(wordsOf(row), list)
  }
  return pairs
}

/** How often two reviewers came to the same end about a piece, with the same criteria. */
export async function agreementIn(projectId: number) {
  const { rows } = await db.rawQuery<{ rows: Array<{ first: boolean; second: boolean }> }>(
    `select one.in_order as first, two.in_order as second
     from work_pieces piece
     join work_reviews one on one.piece_id = piece.id and one.slot = 1
     join work_reviews two on two.piece_id = piece.id and two.slot = 2
     where piece.project_id = ? and one.revision = two.revision
       and one.in_order is not null and two.in_order is not null`,
    [projectId]
  )
  return describeAgreement(rows.map(({ first, second }): Pair => [codeOf(first), codeOf(second)]))
}

/** How much came in and how far the reviews are. */
export async function progressOf(projectId: number) {
  const { rows } = await db.rawQuery<{
    rows: Array<Record<'pieces' | 'drawn' | 'open' | 'sent' | 'unassigned', number>>
  }>(
    `select count(distinct piece.id)::int as pieces,
            (count(distinct piece.id) filter (where piece.drawn))::int as drawn,
            (count(review.id) filter (where review.sent_at is null))::int as open,
            (count(review.id) filter (where review.sent_at is not null))::int as sent,
            (count(review.id) filter (where review.sent_at is null
               and num_nonnulls(review.reviewer_person_id, review.reviewer_user_id) = 0))::int
              as unassigned
     from work_pieces piece
     left join work_reviews review on review.piece_id = piece.id
     where piece.project_id = ?`,
    [projectId]
  )
  return rows[0]
}
