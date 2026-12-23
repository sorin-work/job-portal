import { test } from '@japa/runner'
import type { ApplicationStatus } from '#models/application'
import { STAGES, isActive } from '#domain/pipeline'
import { toCsv } from '#domain/csv'
import {
  LONGEST_SHOWN,
  WAITING_STAGES,
  hiringReport,
  journeyOf,
  parsePeriod,
  periodStart,
  reportCsv,
  stayIn,
  stepNumbers,
  verdict,
  wentOnFrom,
  wentOnText,
  type Applicant,
  type StepRow,
  type WaitingStage,
} from '#domain/hiring_report'

const DAY = 86_400_000
const START = Date.UTC(2026, 5, 1)
const day = (value: number) => START + value * DAY
const NOW = day(100)

let ids = 0
/** `person(0, ['reviewing', 3], ['rejected', 5])`: applied on day 0, and so on. */
function person(applied: number, ...moves: Array<[ApplicationStatus, number]>): Applicant {
  const last = moves[moves.length - 1]
  return {
    id: ++ids,
    jobId: 1,
    status: last?.[0] ?? 'new',
    appliedAt: day(applied),
    withdrawnAt: last?.[0] === 'withdrawn' ? day(last[1]) : null,
    anonymisedAt: null,
    moves: [
      { to: 'new' as const, at: day(applied) },
      ...moves.map(([to, at]) => ({ to, at: day(at) })),
    ],
  }
}

const stay = (applicant: Applicant, stage: WaitingStage) => stayIn(journeyOf(applicant, NOW), stage)
const wentOn = (applicant: Applicant, stage: WaitingStage) =>
  wentOnFrom(journeyOf(applicant, NOW), stage)
const many = (count: number, make: () => Applicant) => Array.from({ length: count }, make)
const report = (applicants: Applicant[], since: Date | null = null, up = new Map()) =>
  hiringReport(applicants, up, since, new Date(NOW))
const row = (applicants: Applicant[], stage: WaitingStage) =>
  report(applicants).stages.find((numbers) => numbers.stage === stage)!

test('the stages people wait in are the active ones of the pipeline', ({ assert }) => {
  assert.deepEqual([...WAITING_STAGES], STAGES.filter(isActive))
})

test.group('Days in a stage', () => {
  test('from coming into it to leaving it', ({ assert }) => {
    const applicant = person(0, ['reviewing', 3], ['interview', 10], ['rejected', 12.5])
    assert.deepEqual(stay(applicant, 'new'), { days: 3, over: true })
    assert.deepEqual(stay(applicant, 'reviewing'), { days: 7, over: true })
    assert.deepEqual(stay(applicant, 'interview'), { days: 2.5, over: true })
    assert.isNull(stay(applicant, 'offer'))
  })

  test('back and forth adds up, once per applicant', ({ assert }) => {
    const applicant = person(0, ['reviewing', 2], ['new', 5], ['reviewing', 6], ['rejected', 10])
    assert.deepEqual(stay(applicant, 'new'), { days: 3, over: true })
    assert.deepEqual(stay(applicant, 'reviewing'), { days: 7, over: true })
    assert.equal(row([applicant], 'reviewing').came, 1)
    assert.equal(row([applicant], 'reviewing').times.count, 1)
  })

  test('back in a stage and still there: not over', ({ assert }) => {
    const applicant = person(80, ['interview', 85], ['reviewing', 90])
    assert.deepEqual(stay(applicant, 'reviewing'), { days: 10, over: false })
    assert.deepEqual(stay(person(80, ['reviewing', 82], ['new', 90]), 'new'), {
      days: 12,
      over: false,
    })
  })

  test('a skipped stage has no days', ({ assert }) => {
    const applicant = person(0, ['interview', 4])
    assert.isNull(stay(applicant, 'reviewing'))
    assert.equal(row([applicant], 'reviewing').came, 0)
  })

  test('the time between a rejection and taking it back belongs to no stage', ({ assert }) => {
    const applicant = person(0, ['reviewing', 1], ['rejected', 3], ['reviewing', 20], ['offer', 22])
    assert.deepEqual(stay(applicant, 'reviewing'), { days: 4, over: true })
    const numbers = row([applicant], 'reviewing')
    assert.deepEqual([numbers.wentOn, numbers.rejected], [1, 0])
  })

  test('withdrawing ends the wait without an answer', ({ assert }) => {
    assert.deepEqual(stay(person(0, ['reviewing', 3], ['withdrawn', 9]), 'reviewing'), {
      days: 6,
      over: false,
    })
  })

  test('deleting the account stops the clock', ({ assert }) => {
    const waiting = { ...person(0, ['reviewing', 3]), anonymisedAt: day(8) }
    assert.deepEqual(stay(waiting, 'reviewing'), { days: 5, over: false })
    assert.equal(journeyOf(waiting, NOW).outcome, 'left')
    // Tidied up later: nobody was waiting for that.
    const tidied = { ...person(0, ['reviewing', 3], ['rejected', 90]), anonymisedAt: day(8) }
    assert.deepEqual(stay(tidied, 'reviewing'), { days: 5, over: false })
    // Decided before: nothing changes.
    const before = { ...person(0, ['rejected', 3]), anonymisedAt: day(8) }
    assert.deepEqual(stay(before, 'new'), { days: 3, over: true })
    // A stage reached after that was not waited in, but it was reached.
    const after = { ...person(0, ['offer', 3], ['hired', 20]), anonymisedAt: day(2) }
    assert.isNull(stay(after, 'offer'))
    assert.isTrue(wentOn(after, 'offer'))
    assert.equal(journeyOf(after, NOW).outcome, 'hired')
  })

  test('a clock that was set back gives no negative days', ({ assert }) => {
    const applicant = person(10, ['reviewing', 9.99], ['interview', 9.98], ['rejected', 12])
    assert.deepEqual(stay(applicant, 'new'), { days: 0, over: true })
    assert.deepEqual(stay(applicant, 'reviewing'), { days: 0, over: true })
    assert.deepEqual(stay(applicant, 'interview'), { days: 2, over: true })
    assert.deepEqual(stay(person(100.5), 'new'), { days: 0, over: false })
  })

  test('without a whole history the application itself is right', ({ assert }) => {
    const bare = { ...person(90), moves: [] }
    assert.deepEqual(stay(bare, 'new'), { days: 10, over: false })
    const moved = { ...person(90), status: 'interview' as const }
    assert.equal(report([moved]).waiting.longest[0].stage, 'interview')
    const withdrawn = { ...person(90), status: 'withdrawn' as const, withdrawnAt: day(94) }
    assert.deepEqual(stay(withdrawn, 'new'), { days: 4, over: false })
  })
})

test.group('Who went on', () => {
  test('a later stage counts, also after skipping one', ({ assert }) => {
    const applicant = person(0, ['interview', 4], ['rejected', 9])
    assert.isTrue(wentOn(applicant, 'new'))
    assert.isFalse(wentOn(applicant, 'interview'))
  })

  test('moving back does not undo it, and does not count as going on', ({ assert }) => {
    const back = person(0, ['reviewing', 1], ['interview', 4], ['reviewing', 6], ['rejected', 9])
    assert.isTrue(wentOn(back, 'reviewing'))
    assert.isFalse(wentOn(back, 'interview'))
    assert.equal(row([back], 'interview').rejected, 1)
    // Reviewed only after the interview: from there nobody went further.
    assert.isFalse(wentOn(person(0, ['interview', 4], ['reviewing', 6]), 'reviewing'))
  })

  test('hired is what comes after an offer', ({ assert }) => {
    assert.isTrue(wentOn(person(0, ['offer', 2], ['hired', 3]), 'offer'))
    assert.isFalse(wentOn(person(0, ['offer', 2], ['rejected', 3]), 'offer'))
  })

  test('the four parts add up, and withdrawn is not rejected', ({ assert }) => {
    const applicants = [
      person(0, ['reviewing', 1], ['interview', 2]),
      person(0, ['reviewing', 1]),
      person(0, ['reviewing', 1], ['new', 2]),
      person(0, ['reviewing', 1], ['rejected', 2]),
      person(0, ['reviewing', 1], ['withdrawn', 2]),
      { ...person(0, ['reviewing', 1]), anonymisedAt: day(5) },
    ]
    const numbers = row(applicants, 'reviewing')
    assert.include(numbers, { came: 6, wentOn: 1, open: 2, rejected: 1, left: 2 })
    assert.equal(wentOnText(numbers), '1 of 2')
  })
})

test.group('The report', () => {
  test('nobody at all', ({ assert }) => {
    const empty = report([])
    assert.equal(empty.applied, 0)
    assert.lengthOf(empty.months, 1)
    assert.equal(verdict(empty).text, 'Nobody applied in this period.')
    const since = report([], periodStart('3', new Date(NOW)))
    assert.lengthOf(since.months, 3)
  })

  test('stages are about who applied in the period, hires about when it happened', ({ assert }) => {
    // Applied before the period, hired in it.
    const early = person(0, ['offer', 50], ['hired', 95])
    // Applied before it, and still waiting.
    const waiting = person(1, ['reviewing', 2])
    const recent = person(95)
    const numbers = report([early, waiting, recent], new Date(day(90)))
    assert.equal(numbers.applied, 1)
    assert.equal(numbers.stages[0].came, 1)
    assert.equal(numbers.stages[1].came, 0)
    assert.equal(numbers.hired, 1)
    assert.deepEqual(numbers.toHire.half, { days: 95, more: false })
    assert.equal(numbers.waiting.stages.find((one) => one.stage === 'reviewing')!.count, 1)
  })

  test('a hire before the period is not in it', ({ assert }) => {
    const numbers = report([person(0, ['offer', 5], ['hired', 9])], new Date(day(90)))
    assert.equal(numbers.hired, 0)
    assert.isNull(numbers.toHire.half)
  })

  test('from the first day the advert was up', ({ assert }) => {
    const hired = person(40, ['offer', 45], ['hired', 50])
    assert.equal(report([hired], null, new Map([[1, day(10)]])).fromAdvert.half!.days, 40)
    // A record that cannot be right counts from the application.
    assert.equal(report([hired], null, new Map([[1, day(48)]])).fromAdvert.half!.days, 10)
    assert.equal(report([hired]).fromAdvert.half!.days, 10)
  })

  test('waiting counts from the last arrival, the longest first', ({ assert }) => {
    const back = person(0, ['interview', 10], ['reviewing', 90])
    const long = person(20)
    const gone = { ...person(5), anonymisedAt: day(50) }
    const { waiting } = report([back, long, gone, person(0, ['rejected', 4])])
    assert.deepEqual(
      waiting.longest.map(({ id, stage, days }) => ({ id, stage, days })),
      [
        { id: long.id, stage: 'new', days: 80 },
        { id: back.id, stage: 'reviewing', days: 10 },
      ]
    )
    assert.equal(waiting.gone, 1)
    assert.lengthOf(report(many(30, () => person(1))).waiting.longest, LONGEST_SHOWN)
  })

  test('months begin at midnight UTC and none is left out', ({ assert }) => {
    const at = (iso: string) => ({ ...person(0), moves: [], appliedAt: Date.parse(iso) })
    const applicants = [at('2026-06-30T23:59:59Z'), at('2026-07-01T00:00:00Z')]
    assert.deepEqual(
      report(applicants).months.map(({ month, applied }) => [month, applied]),
      [
        ['2026-06', 1],
        ['2026-07', 1],
        ['2026-08', 0],
        ['2026-09', 0],
      ]
    )
    // The month of the hire, not of the application.
    const { months } = report([person(29, ['offer', 30], ['hired', 31])])
    assert.deepEqual(months.map(({ applied, hired }) => [applied, hired]).slice(0, 2), [
      [1, 0],
      [0, 1],
    ])
  })

  test('periods', ({ assert }) => {
    const now = new Date('2026-02-28T23:30:00-05:00')
    assert.equal(periodStart('3', now)!.toISOString(), '2026-01-01T00:00:00.000Z')
    assert.isNull(periodStart('all', now))
    assert.equal(parsePeriod('12'), '12')
    for (const value of [undefined, '7', 'toString', ['3'], '']) {
      assert.equal(parsePeriod(value), '6')
    }
  })
})

test.group('The sentence', () => {
  test('names the stage in which half stay the longest', ({ assert }) => {
    const applicants = [
      ...many(12, () => person(0, ['reviewing', 2], ['rejected', 20])),
      person(0, ['reviewing', 60]),
    ]
    assert.deepEqual(verdict(report(applicants)), {
      stage: 'reviewing',
      text: 'It gets stuck in Reviewing: half of the applicants who come into it stay 18 days or longer. 1 applicant is waiting there now, for 40 days.',
    })
  })

  test('those who still wait can be what makes it slow', ({ assert }) => {
    const applicants = [
      ...many(3, () => person(50, ['reviewing', 51], ['rejected', 52])),
      ...many(12, () => person(50, ['reviewing', 51])),
    ]
    const { stage, text } = verdict(report(applicants))
    assert.equal(stage, 'reviewing')
    assert.include(text, 'stay more than 49 days. 12 applicants are waiting there now')
  })

  test('few applicants in a stage are not enough for a sentence', ({ assert }) => {
    // Interviews are slowest, but only two people had one.
    const applicants = [
      ...many(12, () => person(0, ['rejected', 5])),
      ...many(2, () => person(0, ['interview', 1], ['rejected', 60])),
    ]
    assert.equal(verdict(report(applicants)).stage, 'new')
    const few = verdict(report(many(4, () => person(70))))
    assert.isNull(few.stage)
    assert.equal(
      few.text,
      'Too few people applied in this period to say where it gets stuck: 4 applicants. The longest wait right now is 30 days, in New.'
    )
  })

  test('quick everywhere, or too early', ({ assert }) => {
    const quick = verdict(report(many(12, () => person(0, ['rejected', 1]))))
    assert.isNull(quick.stage)
    assert.match(quick.text, /^Nothing gets stuck/)
    const early = verdict(report(many(12, () => person(99))))
    assert.isNull(early.stage)
    assert.match(early.text, /^Nothing is stuck so far/)
  })

  test('a tie goes to the stage where more wait', ({ assert }) => {
    const applicants = [
      ...many(12, () => person(0, ['reviewing', 10], ['rejected', 20.2])),
      person(99),
    ]
    assert.equal(verdict(report(applicants)).stage, 'new')
  })
})

test.group('Interviews and other steps', () => {
  const step = (changes: Partial<StepRow>): StepRow => ({
    kind: 'interview',
    status: 'invited',
    endReason: null,
    started: false,
    overdue: false,
    applicationOpen: true,
    total: 1,
    ...changes,
  })

  test('every invitation is in one column', ({ assert }) => {
    const [numbers] = stepNumbers([
      step({ total: 2 }),
      step({ overdue: true, total: 3 }),
      step({ applicationOpen: false }),
      // Ran out before the application was rejected.
      step({ applicationOpen: false, overdue: true }),
      step({ status: 'active', started: true, overdue: true }),
      step({ status: 'finished', started: true, endReason: 'complete', total: 5 }),
      step({ status: 'finished', started: true, endReason: 'time' }),
      step({ status: 'finished', started: true, endReason: 'abandoned' }),
      step({ status: 'finished', started: true, endReason: 'technical' }),
      step({ status: 'person' }),
    ])
    assert.deepEqual(numbers, {
      kind: 'interview',
      sent: 17,
      started: 9,
      finished: 6,
      stopped: 2,
      expired: 4,
      declined: 1,
      closed: 1,
      open: 3,
    })
  })

  test('a step nobody was sent is not shown, and a video has no start', ({ assert }) => {
    const numbers = stepNumbers([step({ kind: 'video', status: 'finished', started: null })])
    assert.lengthOf(numbers, 1)
    assert.isNull(numbers[0].started)
    assert.equal(numbers[0].finished, 1)
  })
})

test('the file has the numbers, marks lower limits and names nobody', ({ assert }) => {
  const numbers = report([person(0, ['reviewing', 2.25]), person(95)])
  const { header, rows } = reportCsv(numbers, [])
  const lines = toCsv(header, rows).split('\r\n')
  assert.include(lines, 'Stages,New,Came into it,2,,,Applied in the period')
  assert.include(lines, 'Stages,New,Days until half,2.3,,2,Applied in the period')
  assert.isTrue(lines.some((line) => /^Stages,Reviewing,Days until half,97.8,yes,1,/.test(line)))
  assert.isTrue(lines.some((line) => line.startsWith('Months,2026-06,Applied,1,')))
  assert.isTrue(rows.every((cells) => cells.length === header.length))
})
