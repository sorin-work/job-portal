import type { ApplicationStatus } from '#models/application'
import { STAGE_LABELS, isActive } from './pipeline.js'
import { monthOf, monthRange } from './llm_usage.js'
import {
  SMALL_GROUP,
  daysText,
  shareText,
  timeText,
  timesOf,
  wholeDays,
  type Days,
  type Stay,
  type Times,
} from './waiting_times.js'

/**
 * Where hiring gets stuck, worked out from the moves of applicants. It is
 * about the process: no number here is about a member of the team, and none
 * splits candidates by who they are. The words are defined in
 * docs/hiring-analytics.md; the short version is on the page.
 */

/** The stages people wait in, in their order. */
export const WAITING_STAGES = ['new', 'reviewing', 'interview', 'offer'] as const
export type WaitingStage = (typeof WAITING_STAGES)[number]

const ORDER: ApplicationStatus[] = [...WAITING_STAGES, 'hired']
const isWaitingStage = (status: ApplicationStatus): status is WaitingStage =>
  (WAITING_STAGES as readonly string[]).includes(status)

const DAY = 24 * 60 * 60 * 1000

/** Half of the applicants through a stage in less than this is not "stuck". */
export const QUICK_DAYS = 3

/** The page shows this many months at most; the CSV has all. */
export const MONTHS_SHOWN = 24

/** How many of those who wait the longest are listed by name. */
export const LONGEST_SHOWN = 10

// Periods. Whole calendar months in UTC, like the AI budgets: colleagues in
// two countries should see the same numbers behind the same link.

export const PERIODS = {
  '3': '3 months',
  '6': '6 months',
  '12': '12 months',
  'all': 'All time',
} as const
export type Period = keyof typeof PERIODS

export function parsePeriod(value: unknown): Period {
  return typeof value === 'string' && Object.hasOwn(PERIODS, value) ? (value as Period) : '6'
}

/** The first moment of the period: this month and the ones before it. Null for all time. */
export function periodStart(period: Period, now: Date): Date | null {
  if (period === 'all') return null
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - Number(period) + 1))
}

// What one applicant went through

/** Times are in milliseconds. */
export type Applicant = {
  id: number
  jobId: number
  status: ApplicationStatus
  appliedAt: number
  withdrawnAt: number | null
  /** When the account behind it was deleted. */
  anonymisedAt: number | null
  /** In the order they were written down. */
  moves: Array<{ to: ApplicationStatus; at: number }>
}

/** From arriving in a stage to leaving it, once. */
export type Visit = {
  stage: WaitingStage
  from: number
  /** Null while they are there. */
  to: number | null
  /** They withdrew or deleted their account; nobody decided anything. */
  left: boolean
  /** Null when it began after the account was deleted: nobody was waiting. */
  days: number | null
}

export type Journey = {
  id: number
  jobId: number
  appliedAt: number
  /** Every stage and decision in order, the application first. */
  steps: ApplicationStatus[]
  visits: Visit[]
  /** What `stayIn` says about each stage they were in. */
  stays: Partial<Record<WaitingStage, Stay>>
  outcome: 'open' | 'hired' | 'rejected' | 'left'
  hiredAt: number | null
}

/**
 * Follows one applicant through the history. Only the order of the moves and
 * where they lead count; "from" is not read, because a move and a withdrawal
 * at the same moment can both name the same one. Clocks are corrected now and
 * then, so a move is never earlier than the one before it.
 */
export function journeyOf(applicant: Applicant, now: number): Journey {
  const end = Math.max(now, applicant.appliedAt)
  const moves = [...applicant.moves]
  if (moves[0]?.to !== 'new') moves.unshift({ to: 'new', at: applicant.appliedAt })
  const last = moves[moves.length - 1]
  if (last.to !== applicant.status) {
    // What the application says about itself is right, the history is not whole.
    const at = applicant.status === 'withdrawn' ? applicant.withdrawnAt : null
    moves.push({ to: applicant.status, at: at ?? last.at })
  }

  const gone = applicant.anonymisedAt
  const visits: Visit[] = []
  let time = applicant.appliedAt
  let hiredAt: number | null = null
  for (const [index, move] of moves.entries()) {
    time = Math.min(end, Math.max(time, move.at))
    if (move.to === 'hired') hiredAt = time
    if (!isWaitingStage(move.to)) continue
    const next = moves[index + 1]
    const nextAt = next ? Math.min(end, Math.max(time, next.at)) : null
    const cut = gone !== null && (nextAt === null || nextAt > gone)
    const to = cut ? Math.max(time, gone) : nextAt
    visits.push({
      stage: move.to,
      from: time,
      to,
      left: cut || next?.to === 'withdrawn',
      days: gone !== null && time > gone ? null : ((to ?? end) - time) / DAY,
    })
  }

  const { status } = applicant
  let outcome: Journey['outcome'] = 'open'
  if (status === 'hired' || status === 'rejected') outcome = status
  else if (status === 'withdrawn' || gone !== null) outcome = 'left'

  return {
    id: applicant.id,
    jobId: applicant.jobId,
    appliedAt: applicant.appliedAt,
    steps: moves.map((move) => move.to),
    visits,
    stays: staysOf(visits),
    outcome,
    hiredAt,
  }
}

/**
 * The days one applicant spent in a stage, all visits together. It is over
 * when the last visit ended with a move by the company. Null when they were
 * never there.
 */
export function stayIn(journey: Journey, stage: WaitingStage): Stay | null {
  return journey.stays[stage] ?? null
}

function staysOf(visits: Visit[]): Journey['stays'] {
  const stays: Journey['stays'] = {}
  for (const { stage, to, left, days } of visits) {
    if (days === null) continue
    stays[stage] = { days: (stays[stage]?.days ?? 0) + days, over: to !== null && !left }
  }
  return stays
}

/** Whether they were in a later stage, or hired, after having been in this one. */
export function wentOnFrom(journey: Journey, stage: WaitingStage) {
  const rank = ORDER.indexOf(stage)
  return journey.steps
    .slice(journey.steps.indexOf(stage))
    .some((step) => ORDER.indexOf(step) > rank)
}

// The numbers

export type StageNumbers = {
  stage: WaitingStage
  /** Who was ever in it. Somebody who skipped it is not. */
  came: number
  /** The rest is split so that the four add up to `came`. */
  wentOn: number
  open: number
  rejected: number
  left: number
  times: Times
}

export type WaitingNow = {
  stage: WaitingStage
  count: number
  half: Days | null
  longest: number | null
}

export type MonthNumbers = {
  /** "2026-12" */
  month: string
  /** Applied in this month. */
  applied: number
  /** Hired in this month, whenever they applied. */
  hired: number
  /** Of those who applied in this month. */
  stages: Record<WaitingStage, Times>
}

export type HiringReport = {
  applied: number
  hired: number
  /** From the application to the hire, for everyone hired in the period. */
  toHire: Times
  /** From the first day the advert was up. */
  fromAdvert: Times
  stages: StageNumbers[]
  waiting: {
    stages: WaitingNow[]
    /** In a stage, but the candidate deleted the account: nobody waits. */
    gone: number
    longest: Array<{ id: number; jobId: number; stage: WaitingStage; days: number }>
  }
  months: MonthNumbers[]
}

const stagesOf = (journeys: Journey[], stage: WaitingStage) =>
  timesOf(journeys.map((journey) => stayIn(journey, stage)).filter((stay) => stay !== null))

function stageNumbers(journeys: Journey[], stage: WaitingStage): StageNumbers {
  const came = journeys.filter((journey) => journey.steps.includes(stage))
  const others = came.filter((journey) => !wentOnFrom(journey, stage))
  const ended = (outcome: Journey['outcome']) =>
    others.filter((journey) => journey.outcome === outcome).length
  return {
    stage,
    came: came.length,
    wentOn: came.length - others.length,
    open: ended('open'),
    rejected: ended('rejected'),
    left: ended('left'),
    times: stagesOf(came, stage),
  }
}

function waitingNow(journeys: Journey[], now: number) {
  const rows = journeys
    .filter((journey) => journey.outcome === 'open')
    .map((journey) => {
      // The stage they are in is the last one they came into, and since then.
      const { stage, from } = journey.visits[journey.visits.length - 1]
      return { id: journey.id, jobId: journey.jobId, stage, days: Math.max(0, now - from) / DAY }
    })
    .sort((a, b) => b.days - a.days || a.id - b.id)
  return {
    stages: WAITING_STAGES.map((stage) => {
      const here = rows.filter((row) => row.stage === stage)
      return {
        stage,
        count: here.length,
        // Not an estimate of anything: how long it has been until now.
        half: timesOf(here.map(({ days }) => ({ days, over: true }))).half,
        longest: here[0]?.days ?? null,
      }
    }),
    longest: rows.slice(0, LONGEST_SHOWN),
  }
}

/** Every month from the first to the last, also those in which nothing happened. */
function monthsBetween(first: number, last: number) {
  const months: string[] = []
  let month = monthOf(new Date(first))
  const end = monthOf(new Date(last))
  while (month <= end) {
    months.push(month)
    month = monthOf(monthRange(month).to)
  }
  return months
}

/**
 * All numbers of the page. `applicants` has at least those who applied in the
 * period, everyone hired in it and everyone who is still in a stage;
 * `upSince` says when each advert was first published.
 *
 * Stages count who applied in the period, hires what happened in it, and
 * "waiting" everyone who waits today.
 */
export function hiringReport(
  applicants: Applicant[],
  upSince: Map<number, number>,
  since: Date | null,
  at: Date
): HiringReport {
  const now = at.getTime()
  const from = since?.getTime() ?? -Infinity
  const journeys = applicants.map((applicant) => journeyOf(applicant, now))
  const cohort = journeys.filter((journey) => journey.appliedAt >= from)
  const hires = journeys.filter((journey) => journey.hiredAt !== null && journey.hiredAt >= from)
  const over = (start: number, hiredAt: number) => ({
    days: Math.max(0, hiredAt - start) / DAY,
    over: true,
  })

  const byMonth = new Map<string, Journey[]>()
  for (const journey of cohort) {
    const month = monthOf(new Date(journey.appliedAt))
    const applied = byMonth.get(month)
    if (applied) applied.push(journey)
    else byMonth.set(month, [journey])
  }
  const hiredIn = new Map<string, number>()
  for (const { hiredAt } of hires) {
    const month = monthOf(new Date(hiredAt!))
    hiredIn.set(month, (hiredIn.get(month) ?? 0) + 1)
  }
  const first = since
    ? since.getTime()
    : journeys.reduce((min, journey) => Math.min(min, journey.appliedAt), now)

  return {
    applied: cohort.length,
    hired: hires.length,
    toHire: timesOf(hires.map(({ appliedAt, hiredAt }) => over(appliedAt, hiredAt!))),
    fromAdvert: timesOf(
      hires.map(({ jobId, appliedAt, hiredAt }) =>
        // Nobody applies before the advert is up, whatever the record says.
        over(Math.min(upSince.get(jobId) ?? appliedAt, appliedAt), hiredAt!)
      )
    ),
    stages: WAITING_STAGES.map((stage) => stageNumbers(cohort, stage)),
    waiting: {
      ...waitingNow(journeys, now),
      gone: applicants.filter((one) => one.anonymisedAt !== null && isActive(one.status)).length,
    },
    months: monthsBetween(first, now).map((month) => {
      const applied = byMonth.get(month) ?? []
      return {
        month,
        applied: applied.length,
        hired: hiredIn.get(month) ?? 0,
        stages: Object.fromEntries(
          WAITING_STAGES.map((stage) => [stage, stagesOf(applied, stage)])
        ) as MonthNumbers['stages'],
      }
    }),
  }
}

// The sentence at the top

const applicantsText = (count: number) =>
  count === 1 ? '1 applicant' : `${count.toLocaleString('en-GB')} applicants`

/**
 * Says in words where it gets stuck, by this rule: of the stages that at least
 * SMALL_GROUP applicants of the period came into, the one in which half of
 * them stay the longest, in whole days; with the same number of days, the one
 * where more people wait now. Below QUICK_DAYS nothing is stuck.
 */
export function verdict(report: Pick<HiringReport, 'applied' | 'stages' | 'waiting'>): {
  stage: WaitingStage | null
  text: string
} {
  const waitingIn = (stage: WaitingStage) =>
    report.waiting.stages.find((row) => row.stage === stage)!
  const [longest] = report.waiting.longest
  const longestText = longest
    ? ` The longest wait right now is ${daysText(longest.days)}, in ${STAGE_LABELS[longest.stage]}.`
    : ''

  if (report.applied === 0) {
    return { stage: null, text: `Nobody applied in this period.${longestText}` }
  }
  const measured = report.stages
    .filter((row) => row.times.count >= SMALL_GROUP)
    .map((row) => ({ stage: row.stage, half: row.times.half! }))
  if (measured.length === 0) {
    return {
      stage: null,
      text: `Too few people applied in this period to say where it gets stuck: ${applicantsText(report.applied)}.${longestText}`,
    }
  }

  const slowest = measured.reduce((a, b) => {
    const more = wholeDays(b.half.days) - wholeDays(a.half.days)
    if (more !== 0) return more > 0 ? b : a
    return waitingIn(b.stage).count > waitingIn(a.stage).count ? b : a
  })
  if (slowest.half.days < QUICK_DAYS) {
    // "More than one day" may still become a month.
    const early = measured.some(({ half }) => half.more)
    return {
      stage: null,
      text: early
        ? `Nothing is stuck so far, but many applicants came only recently.${longestText}`
        : `Nothing gets stuck: in every stage that enough applicants reached, half of them had left it within ${QUICK_DAYS} days.${longestText}`,
    }
  }
  const { count, longest: there } = waitingIn(slowest.stage)
  const label = STAGE_LABELS[slowest.stage]
  const stay = slowest.half.more
    ? timeText(slowest.half)
    : `${daysText(slowest.half.days)} or longer`
  const waiting =
    count === 0
      ? 'Nobody is waiting there now.'
      : count === 1
        ? `1 applicant is waiting there now, for ${daysText(there!)}.`
        : `${applicantsText(count)} are waiting there now, the longest for ${daysText(there!)}.`
  return {
    stage: slowest.stage,
    text: `It gets stuck in ${label}: half of the applicants who come into it stay ${stay}. ${waiting}`,
  }
}

// Interviews and the other steps

export const STEP_KINDS = {
  interview: 'Written interviews',
  exercise: 'Coding exercises',
  video: 'Video questions',
  case: 'Cases',
} as const
export type StepKind = keyof typeof STEP_KINDS

/** Rows that look the same, counted by the database. */
export type StepRow = {
  kind: StepKind
  status: 'invited' | 'active' | 'finished' | 'person' | 'declined'
  endReason: string | null
  /** Null where a start is not recorded. */
  started: boolean | null
  /** The time ran out before anybody decided about the application. */
  overdue: boolean
  /** Whether the application is still in a stage. */
  applicationOpen: boolean
  total: number
}

export type StepNumbers = {
  kind: StepKind
  sent: number
  started: number | null
  finished: number
  /** Started and not brought to an end. */
  stopped: number
  /** Never started, and the time ran out. */
  expired: number
  /** The candidate asked for a person or another way. */
  declined: number
  /** The application ended first. */
  closed: number
  /** Can still be done. */
  open: number
}

/** Each invitation is in one of finished, stopped, expired, declined, closed and open. */
export function stepNumbers(rows: StepRow[]): StepNumbers[] {
  return (Object.keys(STEP_KINDS) as StepKind[])
    .map((kind) => {
      const numbers: StepNumbers = {
        kind,
        sent: 0,
        started: kind === 'video' ? null : 0,
        finished: 0,
        stopped: 0,
        expired: 0,
        declined: 0,
        closed: 0,
        open: 0,
      }
      for (const row of rows.filter((one) => one.kind === kind)) {
        numbers.sent += row.total
        if (numbers.started !== null && row.started) numbers.started += row.total
        numbers[stepState(row)] += row.total
      }
      return numbers
    })
    .filter((numbers) => numbers.sent > 0)
}

function stepState(row: StepRow) {
  if (row.status === 'person' || row.status === 'declined') return 'declined'
  if (row.status === 'finished') {
    return row.endReason === 'abandoned' || row.endReason === 'technical' ? 'stopped' : 'finished'
  }
  if (row.status === 'invited' && row.overdue) return 'expired'
  return row.applicationOpen ? 'open' : 'closed'
}

// The file

export const PART_NOTES = {
  applied: 'Applied in the period',
  happened: 'Hired in the period, whenever they applied',
  now: 'Waiting now, whenever they applied',
} as const

const CSV_HEADER = ['Part', 'Name', 'Measure', 'Value', 'More than', 'Applicants', 'Who is counted']

/**
 * One number per line, so that a spreadsheet can filter and pivot. Days have
 * one decimal; "yes" under "More than" marks a lower limit. No names.
 */
export function reportCsv(report: HiringReport, steps: StepNumbers[]) {
  const rows: unknown[][] = []
  const number = (part: string, name: string, measure: string, value: number, who: string) =>
    rows.push([part, name, measure, value, '', '', who])
  const days = (
    part: string,
    name: string,
    measure: string,
    value: Days | null,
    count: number,
    who: string
  ) => {
    if (value) {
      rows.push([part, name, measure, oneDecimal(value.days), value.more ? 'yes' : '', count, who])
    }
  }
  const { applied, happened, now } = PART_NOTES

  number('Overall', 'All stages', 'Applied', report.applied, applied)
  number('Overall', 'All stages', 'Hired', report.hired, happened)
  for (const [name, times] of [
    ['From application to hire', report.toHire],
    ['From publishing to hire', report.fromAdvert],
  ] as const) {
    days('Overall', name, 'Days until half', times.half, times.count, happened)
    days('Overall', name, 'Days until four in five', times.slow, times.count, happened)
  }
  for (const row of report.stages) {
    const name = STAGE_LABELS[row.stage]
    number('Stages', name, 'Came into it', row.came, applied)
    number('Stages', name, 'Went on', row.wentOn, applied)
    number('Stages', name, 'Still open', row.open, applied)
    number('Stages', name, 'Rejected', row.rejected, applied)
    number('Stages', name, 'Withdrew or deleted the account', row.left, applied)
    days('Stages', name, 'Days until half', row.times.half, row.times.count, applied)
    days('Stages', name, 'Days until four in five', row.times.slow, row.times.count, applied)
  }
  for (const row of report.waiting.stages) {
    const name = STAGE_LABELS[row.stage]
    number('Waiting now', name, 'Waiting', row.count, now)
    days('Waiting now', name, 'Half have waited this many days', row.half, row.count, now)
    const longest = row.longest === null ? null : { days: row.longest, more: false }
    days('Waiting now', name, 'Longest wait in days', longest, row.count, now)
  }
  for (const row of steps) {
    const name = STEP_KINDS[row.kind]
    for (const [measure, value] of Object.entries(STEP_MEASURES)) {
      const count = row[measure as keyof typeof STEP_MEASURES]
      if (count !== null) number('Steps', name, value, count, applied)
    }
  }
  for (const row of report.months) {
    number('Months', row.month, 'Applied', row.applied, applied)
    number('Months', row.month, 'Hired', row.hired, happened)
    for (const stage of WAITING_STAGES) {
      const { half, count } = row.stages[stage]
      days('Months', row.month, `Days until half: ${STAGE_LABELS[stage]}`, half, count, applied)
    }
  }
  return { header: CSV_HEADER, rows }
}

export const STEP_MEASURES = {
  sent: 'Sent',
  started: 'Started',
  finished: 'Finished',
  stopped: 'Started, not finished',
  expired: 'Never started in time',
  declined: 'Asked for another way',
  closed: 'Application ended first',
  open: 'Still possible',
} as const

const oneDecimal = (value: number) => Math.round(value * 10) / 10

/** Of those the company decided about: withdrawn and undecided ones are neither. */
export function wentOnText(row: StageNumbers) {
  return shareText(row.wentOn, row.wentOn + row.rejected)
}
