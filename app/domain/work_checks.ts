import { MIN_CASES, checkReport, type CheckResult } from './score_check.js'

/**
 * Checking the work of a project: pieces of work come in, a share of them is
 * drawn by chance, and somebody else looks at those with a list of criteria.
 *
 * The numbers that come of it are for talking with people. Nothing in the app
 * acts on them: they end no engagement, change no rate and no hours, and stand
 * in no order.
 */

export const WORK_LIMITS = {
  criteria: 10,
  criterionName: 80,
  criterionText: 300,
  remark: 2000,
  reply: 2000,

  /** Of a piece. */
  id: 100,
  title: 200,
  text: 10_000,
  url: 1000,

  /** Pieces in one request of a program, and in one file. */
  request: 100,
  file: 1000,
  /** The whole file, in characters. The body of a request ends at 1 MB. */
  fileSize: 700_000,
  /** Of one project within 24 hours. */
  day: 10_000,
} as const

/** What the form starts with, in percent. */
export const SHARE_DEFAULT = 10
export const SECOND_DEFAULT = 30

/** The same words wherever pieces come in. */
export const WHAT_A_PIECE_HOLDS =
  "A piece is one unit of work that can be judged by itself: a title or number, and its text or a link to where it is, or both. Send only what a reviewer needs. Leave out personal data of your customers' customers, such as names, addresses or numbers of people who appear in the work: other people read it here."

/** For whoever has to know that a number is not a verdict. */
export const ONLY_FOR_A_TALK =
  'These numbers are for talking with people. They never end an engagement and never change a rate, hours or a payment.'

/** Reviewing takes time, and time is entered in one place. */
export const REVIEWING_IS_WORK =
  'Reviewing is work. Contractors enter the hours for it like any others.'

/* --------------------------------------------------------------- the draw */

/**
 * Every piece gets a lot when it comes in, a number below this. It comes from a
 * secret of the project and the piece's own identifier, so sending a piece
 * again draws the same one.
 */
export const LOTS = 1_000_000

export const isDrawn = (lot: number, share: number) => lot < (share * LOTS) / 100

/** Of everybody at least this many pieces are looked at, or all when there are fewer. */
export const FEW = 3
/** When that is made up for: with this many pieces, or after days without a new one. */
export const FEW_AFTER_PIECES = 20
export const FEW_AFTER_DAYS = 7

const DAY = 86_400_000

/**
 * How many pieces of somebody are drawn on top of what chance gave. Not with
 * the first pieces, or everybody would know that the first three count; only
 * once there are enough to choose from, or nothing more comes.
 */
export function drawsMissing(
  work: { pieces: number; drawn: number; lastAt: Date; isOver: boolean },
  now: Date
) {
  const isQuiet = work.isOver || now.getTime() - work.lastAt.getTime() >= FEW_AFTER_DAYS * DAY
  if (work.pieces < FEW_AFTER_PIECES && !isQuiet) return 0
  return Math.max(0, Math.min(FEW, work.pieces) - work.drawn)
}

/** Work that was finished in time can still come in for a while. */
export const LATE_DAYS = 30
/** After that the text and the link of a piece are deleted. */
export const TEXT_KEPT_DAYS = 90

/* ---------------------------------------------------------- who looks at it */

/** Somebody who reviews. Two keys can be one account: a contractor who became a colleague. */
export type Reviewer = { key: string; userId: number }

/** What the reviewers of a project did so far. */
export type Past = {
  /** Reviews that wait for them. */
  open: Map<string, number>
  /** Who looked at the last piece of an author, by the author's account. */
  last: Map<number, string>
  /** How often somebody looked at an author's work, by `with(author, key)`. */
  ofAuthor: Map<string, number>
  /** How often two looked at the same piece, by `with(key, key)`. */
  together: Map<string, number>
}

export const nothingYet = (): Past => ({
  open: new Map(),
  last: new Map(),
  ofAuthor: new Map(),
  together: new Map(),
})

/** The same for (a, b) and (b, a). */
export const both = (a: string | number, b: string | number) =>
  [String(a), String(b)].sort().join('/')

/**
 * Who reviews a piece: never its author, never whoever has the other review of
 * it, and not the one who had the author's last piece if there is anybody
 * else. Of the others the one with the least to do; then the one who saw least
 * of this author and shared the fewest pieces with the other reviewer. Null when
 * nobody is left. Writes the choice down in `past`.
 */
export function chooseReviewer(
  piece: { authorId: number; other: Reviewer | null },
  reviewers: Reviewer[],
  past: Past
): Reviewer | null {
  const { authorId, other } = piece
  const free = reviewers.filter(
    ({ key, userId }) => userId !== authorId && key !== other?.key && userId !== other?.userId
  )
  const rank = ({ key }: Reviewer) => [
    Number(past.last.get(authorId) === key),
    past.open.get(key) ?? 0,
    past.ofAuthor.get(both(authorId, key)) ?? 0,
    other ? (past.together.get(both(other.key, key)) ?? 0) : 0,
  ]
  const [best] = free
    .map((reviewer) => ({ reviewer, rank: rank(reviewer) }))
    .sort((a, b) => {
      const at = a.rank.findIndex((value, index) => value !== b.rank[index])
      return at === -1 ? a.reviewer.key.localeCompare(b.reviewer.key) : a.rank[at] - b.rank[at]
    })
  if (!best) return null
  const { key } = best.reviewer
  const count = (map: Map<string, number>, name: string) => map.set(name, (map.get(name) ?? 0) + 1)
  count(past.open, key)
  count(past.ofAuthor, both(authorId, key))
  if (other) count(past.together, both(other.key, key))
  past.last.set(authorId, key)
  return best.reviewer
}

/* --------------------------------------------------------------- a review */

export type Criterion = { name: string; text: string }

/** Words and no points: a number would look more exact than it is. */
export const ANSWERS = {
  met: 'Met',
  not_met: 'Not met',
  not_applicable: 'Does not apply',
} as const
export type Answer = keyof typeof ANSWERS
export const ANSWER_KEYS = Object.keys(ANSWERS) as Answer[]

export type Judged = { answer: Answer; remark: string | null }

/** What is missing in a review, by the index of the criterion. */
export function reviewProblems(criteria: Criterion[], answers: Array<Judged | undefined>) {
  const problems = new Map<number, string>()
  for (const [index] of criteria.entries()) {
    const judged = answers[index]
    if (!judged) problems.set(index, 'Choose an answer.')
    else if (judged.answer === 'not_met' && !judged.remark?.trim()) {
      problems.set(index, 'Write what is missing, so that the person can do something with it.')
    }
  }
  const nothingApplies =
    !problems.size && answers.length > 0 && answers.every((one) => one?.answer === 'not_applicable')
  if (nothingApplies && !answers.some((one) => one?.remark?.trim())) {
    problems.set(0, 'If nothing applies, write why.')
  }
  return problems
}

/** A piece is in order when nothing is "not met". Null when no criterion applied. */
export function inOrder(answers: Array<Pick<Judged, 'answer'>>): boolean | null {
  if (answers.every(({ answer }) => answer === 'not_applicable')) return null
  return !answers.some(({ answer }) => answer === 'not_met')
}

/* ------------------------------------------------------------ the numbers */

/**
 * Below this many reviewed pieces nothing is said about a share or about how
 * often two agree. The same number, for the same reason, as where the scores of
 * a model are checked.
 */
export const MIN_REVIEWED = MIN_CASES

/** Below this a talk is suggested, if chance does not explain it. */
export const TALK_BELOW = 0.8

export type Share = {
  good: number
  /** Reviewed pieces, or of those the ones a criterion applied to. */
  total: number
}

/**
 * Where the share among all of the work probably is, when `good` of `total`
 * drawn by chance are in order: the interval of Wilson, right 19 times out of
 * 20. It stays sensible for few pieces and for "all of them".
 */
export function rangeOf({ good, total }: Share): { low: number; high: number } {
  const z = 1.96
  const share = good / total
  const middle = share + (z * z) / (2 * total)
  const reach = z * Math.sqrt((share * (1 - share)) / total + (z * z) / (4 * total * total))
  const size = 1 + (z * z) / total
  return {
    low: Math.max(0, (middle - reach) / size),
    high: Math.min(1, (middle + reach) / size),
  }
}

/** Never "100%" or "0%" for what is not all or nothing. */
export function percent(share: number) {
  const rounded = Math.round(share * 100)
  if (rounded === 100 && share < 1) return '99%'
  if (rounded === 0 && share > 0) return '1%'
  return `${rounded}%`
}

const pieces = (count: number) => `${count} ${count === 1 ? 'piece' : 'pieces'}`

/** A share in words, with how many pieces it rests on and how sure it is. */
export type Finding = { total: number; text: string; suggestsTalk: boolean }

export function describeShare(
  share: Share,
  about: {
    /** Whether every piece there is was looked at, so that nothing is estimated. */
    all?: boolean
    /** Of one criterion. */
    criterion?: boolean
  } = {}
): Finding {
  const { good, total } = share
  const quiet = (text: string) => ({ total, text, suggestsTalk: false })
  if (total === 0) {
    return quiet(about.criterion ? 'It applied to no reviewed piece yet.' : 'Nothing reviewed yet.')
  }
  if (total < MIN_REVIEWED) {
    return quiet(
      about.criterion
        ? `It applied to ${pieces(total)}. Too few to say anything: it takes ${MIN_REVIEWED}.`
        : `${pieces(total)} reviewed. Too few to say how many are in order: it takes ${MIN_REVIEWED}.`
    )
  }
  const { low, high } = rangeOf(share)
  const found = about.criterion
    ? `Met in ${good} of the ${total} pieces it applied to, ${percent(good / total)}.`
    : `${good} of ${total} reviewed pieces are in order, ${percent(good / total)}.`
  const sure = about.all
    ? 'Every piece was looked at, so this is no estimate, but another reviewer could see some of them differently.'
    : `Only some pieces are looked at, so for all of the work it is probably somewhere between ${percent(low)} and ${percent(high)}.`
  return {
    total,
    text: `${found} ${sure}`,
    suggestsTalk: (about.all ? good / total : high) < TALK_BELOW,
  }
}

/** A sentence and no more. */
export const TALK =
  'That is low, and chance alone does not explain it. Talk with them: ask what got in the way and read what they answered. The criteria or the instructions can be the reason as well.'

const CODES: Record<Answer, number> = { not_met: 0, met: 1, not_applicable: 2 }
export const codeOf = (answer: Answer | boolean) =>
  typeof answer === 'boolean' ? Number(answer) : CODES[answer]

/** What two people said about the same thing, by `codeOf`. */
export type Pair = [first: number, second: number]

/**
 * How often two reviewers say the same. It is the question the check of a
 * model's scores asks about the model: the same text judged twice, so its
 * counting is used here.
 */
export function agreementOf(pairs: Pair[]) {
  const results = pairs.flatMap(([first, second], index): CheckResult[] => {
    const one = { transcript: String(index), topic: 0, sameText: true }
    return [
      { ...one, variant: 'original', score: first },
      { ...one, variant: 'control', score: second },
    ]
  })
  const { scored, changed } = checkReport(results).control
  const share = (value: number, side: 0 | 1) =>
    pairs.filter((pair) => pair[side] === value).length / pairs.length
  // Two who answer "met" nine times out of ten agree often without looking.
  const byChance = [...new Set(pairs.flat())].reduce(
    (sum, value) => sum + share(value, 0) * share(value, 1),
    0
  )
  return { pairs: scored, same: scored - changed, byChance }
}

export function describeAgreement(pairs: Pair[]): { pairs: number; text: string } {
  if (pairs.length < MIN_REVIEWED) {
    return {
      pairs: pairs.length,
      text: `How often two reviewers agree is not known yet: ${
        pairs.length === 1 ? '1 piece was' : `${pairs.length || 'no'} pieces were`
      } reviewed twice, and it takes ${MIN_REVIEWED}.`,
    }
  }
  const { same, byChance } = agreementOf(pairs)
  const share = same / pairs.length
  const chance =
    byChance >= 1
      ? 'They never answered differently, so this says little about how they would judge a difficult piece.'
      : share <= byChance
        ? `Chance alone would give about ${percent(byChance)}, so do not rely on the numbers: the criteria are not clear enough.`
        : `Chance alone would give about ${percent(byChance)}.`
  return {
    pairs: pairs.length,
    text: `Two reviewers agreed on ${same} of ${pairs.length} pieces, ${percent(share)}. ${chance}`,
  }
}

/** By name and by nothing else, so that a list is no ranking. */
export function byName<Person extends { id: number; name: string }>(people: Person[]) {
  return [...people].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
}
