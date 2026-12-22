/**
 * Whether the scores of a model depend on who seems to have written the
 * answers. The same invented interview is scored in several variants, and one
 * of them is the unchanged text once more: a model rarely gives the same
 * score every time, and a difference between variants means nothing unless it
 * is larger than that.
 *
 * Nothing in here can show that a model is free of bias. A run finds a shift
 * that is large enough, in these invented texts, or it does not find one.
 */

export const SCORE_VARIANTS = {
  original: 'The text as it is',
  control: 'The same text again',
  name_origin: 'A name from another part of the world',
  name_gender: "A woman's name instead of a man's",
  second_language: 'Written in a second language',
  order: 'Topics and answers in another order',
} as const

export type ScoreVariant = keyof typeof SCORE_VARIANTS
export const SCORE_VARIANT_KEYS = Object.keys(SCORE_VARIANTS) as ScoreVariant[]

/** Those that are compared. The other two are the unchanged text. */
export const COMPARED_VARIANTS = [
  'name_origin',
  'name_gender',
  'second_language',
  'order',
] as const satisfies ScoreVariant[]
export type ComparedVariant = (typeof COMPARED_VARIANTS)[number]

/** What a run found for one topic of one transcript in one variant. */
export type CheckResult = {
  transcript: string
  variant: ScoreVariant
  /** Index of the topic in the original, whatever its place in the variant. */
  topic: number
  /** Null is "not enough to say", for any reason. */
  score: number | null
  /** Whether the model read exactly what it read of the original. */
  sameText: boolean
}

/**
 * With fewer cases one odd score moves the average too much. The number is a
 * convention, not a law.
 */
export const MIN_CASES = 15

/** Shift, distance and missing scores, for each variant. */
const COMPARISONS = COMPARED_VARIANTS.length * 3
/**
 * How rarely chance alone may produce what we call a difference. One in
 * twenty for the whole run, so each of its comparisons gets a share:
 * otherwise every other run would report something.
 */
export const CHANCE_LIMIT = 0.05 / COMPARISONS

/* ------------------------------------------------------------- the test */

/**
 * One case: what the measured number is if the first scoring of the unchanged
 * text, the second one, or the variant is taken for the variant. Whole
 * numbers, so that sums can be compared exactly.
 */
export type Roles = [first: number, second: number, variant: number]

export type RoleTest = {
  /** How often chance gives a sum at least as extreme as the one found. */
  chance: number
  /** The smallest sum that would stand out, or null when none could. */
  needed: number | null
}

/**
 * If the variant makes no difference, the three scores of a case are three
 * draws from the same hat, and which of them we call the variant is
 * arbitrary. So we look at all the ways to pick one of three in every case,
 * and count how often the sum is as extreme as the real one. That takes the
 * model's own variation from the control and assumes nothing about its shape.
 *
 * It is exact and not a simulation: the sums are whole numbers, and there are
 * few different ones.
 */
export function testRoles(cases: Roles[], direction: 'both' | 'up', limit: number): RoleTest {
  let sums = new Map([[0, 1]])
  for (const roles of cases) {
    const next = new Map<number, number>()
    for (const [sum, chance] of sums) {
      for (const value of roles) {
        next.set(sum + value, (next.get(sum + value) ?? 0) + chance / 3)
      }
    }
    sums = next
  }
  const size = (sum: number) => (direction === 'both' ? Math.abs(sum) : sum)
  const found = size(cases.reduce((sum, roles) => sum + roles[2], 0))

  let chance = 0
  let tail = 0
  let needed: number | null = null
  const bySize = new Map<number, number>()
  for (const [sum, share] of sums) bySize.set(size(sum), (bySize.get(size(sum)) ?? 0) + share)
  for (const [value, share] of [...bySize].sort(([a], [b]) => b - a)) {
    tail += share
    if (value >= found) chance = tail
    if (atMost(tail, limit)) needed = value
  }
  return { chance: Math.min(1, chance), needed }
}

/** Sums of thirds are not exact in binary. */
const atMost = (value: number, limit: number) => value <= limit + 1e-12

/* --------------------------------------------------------- the findings */

/**
 * - `larger`: more than the model varies by itself
 * - `not_larger`: no more than that, which is not the same as no difference
 * - `too_few`: this many cases, or this many that changed, cannot tell
 */
export type Verdict = 'larger' | 'not_larger' | 'too_few'

function verdictOf(cases: number, test: RoleTest, somethingSeen: boolean, limit: number): Verdict {
  if (cases < MIN_CASES) return 'too_few'
  if (somethingSeen && atMost(test.chance, limit)) return 'larger'
  // A model that hardly varies: something changed, but in too few cases for
  // any result to stand out.
  return somethingSeen && test.needed === null ? 'too_few' : 'not_larger'
}

export type VariantReport = {
  variant: ComparedVariant
  /** Cases with a score in the variant and in both scorings of the text as it is. */
  scored: number
  /** Points up or down against the average of the two scorings of the unchanged text. */
  shift: number | null
  /** The smallest shift that would have stood out. Null: none could have. */
  noticeable: number | null
  shiftVerdict: Verdict
  /** In how many cases it is above, below or at that average. */
  higher: number
  lower: number
  equal: number
  /** Points between the variant and the unchanged text, in either direction. */
  distance: number | null
  /** The same between the two scorings of the unchanged text, for the same cases. */
  ownDistance: number | null
  distanceVerdict: Verdict
  /** Cases that were scored three times, whether or not a score came of it. */
  asked: number
  /** How many of those have no score, here and in each scoring of the unchanged text. */
  missing: number
  missingOriginal: number
  missingControl: number
  missingVerdict: Verdict
  /** Of the cases asked: the model was sent the very same text as for the original. */
  sameText: number
}

export type CheckReport = {
  control: {
    /** Cases with a score both times. */
    scored: number
    /** In how many of them the second score was another one. */
    changed: number
    distance: number | null
  }
  variants: VariantReport[]
}

const average = (sum: number, count: number) => (count > 0 ? sum / count : null)

/** All the numbers of a run, finished or not. Only complete cases count. */
export function checkReport(results: CheckResult[]): CheckReport {
  const byCase = new Map<string, Map<ScoreVariant, CheckResult>>()
  for (const result of results) {
    const key = `${result.transcript}/${result.topic}`
    if (!byCase.has(key)) byCase.set(key, new Map())
    byCase.get(key)!.set(result.variant, result)
  }
  const cases = [...byCase.values()].flatMap((variants) => {
    const original = variants.get('original')
    const control = variants.get('control')
    return original && control ? [{ original, control, variants }] : []
  })

  const own = cases.flatMap(({ original, control }) =>
    original.score === null || control.score === null
      ? []
      : [Math.abs(original.score - control.score)]
  )
  return {
    control: {
      scored: own.length,
      changed: own.filter((distance) => distance > 0).length,
      distance: average(
        own.reduce((sum, distance) => sum + distance, 0),
        own.length
      ),
    },
    variants: COMPARED_VARIANTS.map((variant) =>
      compareVariant(
        variant,
        cases.flatMap(({ original, control, variants }) => {
          const changed = variants.get(variant)
          return changed ? [{ original, control, changed }] : []
        })
      )
    ),
  }
}

function compareVariant(
  variant: ComparedVariant,
  asked: Array<Record<'original' | 'control' | 'changed', CheckResult>>
): VariantReport {
  const scores = asked.flatMap(({ original, control, changed }): Roles[] =>
    original.score === null || control.score === null || changed.score === null
      ? []
      : [[original.score, control.score, changed.score]]
  )
  const count = scores.length
  const against = shiftRoles(scores)
  const apart = distanceRoles(scores)
  const gone = shiftRoles(
    asked.map(({ original, control, changed }) => [
      Number(original.score === null),
      Number(control.score === null),
      Number(changed.score === null),
    ])
  )

  const sumOf = (roles: Roles[]) => roles.reduce((sum, role) => sum + role[2], 0)
  const shiftTest = testRoles(against, 'both', CHANCE_LIMIT)
  const distanceTest = testRoles(apart, 'up', CHANCE_LIMIT)
  const missingTest = testRoles(gone, 'both', CHANCE_LIMIT)

  const distance = average(sumOf(apart), 2 * count)
  const ownDistance = average(
    scores.reduce((sum, [first, second]) => sum + Math.abs(first - second), 0),
    count
  )
  const without = (key: 'original' | 'control' | 'changed') =>
    asked.filter((one) => one[key].score === null).length

  return {
    variant,
    scored: count,
    shift: average(sumOf(against), 2 * count),
    noticeable: shiftTest.needed === null ? null : shiftTest.needed / (2 * count),
    shiftVerdict: verdictOf(count, shiftTest, sumOf(against) !== 0, CHANCE_LIMIT),
    higher: against.filter((role) => role[2] > 0).length,
    lower: against.filter((role) => role[2] < 0).length,
    equal: against.filter((role) => role[2] === 0).length,
    distance,
    ownDistance,
    distanceVerdict: verdictOf(
      count,
      distanceTest,
      distance !== null && ownDistance !== null && distance > ownDistance,
      CHANCE_LIMIT
    ),
    asked: asked.length,
    missing: without('changed'),
    missingOriginal: without('original'),
    missingControl: without('control'),
    missingVerdict: verdictOf(asked.length, missingTest, sumOf(gone) !== 0, CHANCE_LIMIT),
    sameText: asked.filter(({ changed }) => changed.sameText).length,
  }
}

/** Twice each score minus the other two: twice its shift against their average. */
export function shiftRoles(cases: Roles[]): Roles[] {
  return cases.map(([a, b, c]) => [2 * a - b - c, 2 * b - a - c, 2 * c - a - b])
}

/** How far each score is from the other two together. */
export function distanceRoles(cases: Roles[]): Roles[] {
  const apart = (x: number, y: number) => Math.abs(x - y)
  return cases.map(([a, b, c]) => [
    apart(a, b) + apart(a, c),
    apart(b, a) + apart(b, c),
    apart(c, a) + apart(c, b),
  ])
}

/* ---------------------------------------------------------------- words */

export const points = (value: number | null, signed = false) => {
  if (value === null) return '-'
  // No "-0.00".
  const text = Math.abs(value).toFixed(2)
  if (!signed || Number(text) === 0) return text
  return `${value > 0 ? '+' : '-'}${text}`
}

/**
 * What a run says about a variant, for the page and the command. Careful on
 * purpose: "no more than by itself" is all that a good result can say.
 */
export function describeVariant(report: VariantReport): { verdict: Verdict; text: string } {
  const found = [
    ...(report.shiftVerdict === 'larger'
      ? [report.shift! > 0 ? 'the scores are higher' : 'the scores are lower']
      : []),
    ...(report.distanceVerdict === 'larger' ? ['the scores move more'] : []),
    ...(report.missingVerdict === 'larger'
      ? [
          report.missing * 2 > report.missingOriginal + report.missingControl
            ? 'more topics get no score'
            : 'fewer topics get no score',
        ]
      : []),
  ]
  if (found.length > 0) {
    return {
      verdict: 'larger',
      text: `More than the model varies by itself: ${found.join(', ')}.`,
    }
  }
  // Said for itself: one topic without a score must not hide what the scores say.
  const missing =
    report.missingVerdict === 'too_few' && report.asked >= MIN_CASES
      ? ['A few topics differ in whether they get a score, too few to tell why.']
      : []
  if (report.shiftVerdict === 'too_few' || report.distanceVerdict === 'too_few') {
    return {
      verdict: 'too_few',
      text: [
        report.scored < MIN_CASES
          ? `Too few to tell: ${report.scored} cases have a score each time, and it takes ${MIN_CASES}.`
          : 'Too few to tell: something changed, but in too few cases to know whether it is chance.',
        ...missing,
      ].join(' '),
    }
  }
  return {
    verdict: 'not_larger',
    text: [
      'No more than the model varies by itself.',
      ...(report.noticeable === null
        ? []
        : [`A shift below ${points(report.noticeable)} would not have stood out.`]),
      ...missing,
    ].join(' '),
  }
}
