import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CodingAttempt from '#models/coding_attempt'
import CodingExercise from '#models/coding_exercise'
import CodingRun from '#models/coding_run'
import type Job from '#models/job'
import type User from '#models/user'
import {
  DEFAULT_STARTERS,
  INVITATION_DAYS,
  judge,
  type CodeLanguage,
  type ExerciseCopy,
} from '#domain/coding'

const exercise: ExerciseCopy = {
  text: `Drivers scan parcels while they load a van. Now and then a parcel is scanned twice.

Every line of the input is the code of one scan. Print every code **once**, in the order in which it was scanned first.

- Codes are compared as they are: \`ab1\` and \`AB1\` are two parcels.
- Leave out empty lines.
- If there was no scan at all, print \`none\`.`,
  languages: ['javascript', 'typescript', 'python'],
  starters: { ...DEFAULT_STARTERS },
  visibleTests: [
    { name: 'One parcel twice', input: 'A17\nB02\nA17\n', expected: 'A17\nB02' },
    { name: 'Upper and lower case', input: 'ab1\nAB1\n', expected: 'ab1\nAB1' },
  ],
  hiddenTests: [
    { name: 'No scans', input: '', expected: 'none' },
    { name: 'Empty lines', input: '\nC3\n\nC3\nD4\n', expected: 'C3\nD4' },
  ],
  minutes: 45,
}

const first = `const input = require('node:fs').readFileSync(0, 'utf8')
const lines = input.trimEnd().split('\\n')

console.log([...new Set(lines.map((line) => line.toLowerCase()))].join('\\n'))
`
const second = `const input = require('node:fs').readFileSync(0, 'utf8')
const lines = input.trimEnd().split('\\n').filter(Boolean)

// A Set keeps the order in which things were added.
console.log([...new Set(lines)].join('\\n'))
`

/** What the programs above really print, so that no runner is needed here. */
const printed = {
  first: ['a17\nb02\n', 'ab1\n'],
  second: ['A17\nB02\n', 'ab1\nAB1\n', '\n', 'C3\nD4\n'],
}
const results = (outputs: string[]) =>
  [...exercise.visibleTests, ...exercise.hiddenTests]
    .slice(0, outputs.length)
    .map((item, index) =>
      judge(item, { status: 'ok', stdout: outputs[index], stderr: '', ms: 41 + index * 3 })
    )

/**
 * An exercise for one advert, one that was handed in with a run before it,
 * and an invitation that candidate@example.com can take up.
 */
export async function seedDemoExercises(
  job: Job,
  invitedBy: User,
  client: TransactionClientContract
) {
  await CodingExercise.create({ jobId: job.id, enabled: true, ...exercise }, { client })
  const applicationOf = (email: string) =>
    Application.query({ client })
      .where('job_id', job.id)
      .where('candidate_email', email)
      .firstOrFail()

  const sentAt = DateTime.now().minus({ hours: 5 })
  const waiting = await applicationOf('candidate@example.com')
  await CodingAttempt.create(
    {
      applicationId: waiting.id,
      invitedById: invitedBy.id,
      status: 'invited',
      expiresAt: sentAt.plus({ days: INVITATION_DAYS }),
      createdAt: sentAt,
    },
    { client }
  )

  const startedAt = DateTime.now().minus({ hours: 22 })
  const finishedAt = startedAt.plus({ minutes: 19 })
  const language: CodeLanguage = 'javascript'
  const done = await applicationOf('tom.okafor@example.com')
  const attempt = await CodingAttempt.create(
    {
      applicationId: done.id,
      invitedById: invitedBy.id,
      status: 'finished',
      endReason: 'handed_in',
      exercise,
      expiresAt: startedAt.plus({ days: 1 }),
      consentedAt: startedAt,
      startedAt,
      finishedAt,
      secondsUsed: 19 * 60,
      runsUsed: 2,
      language,
      code: second,
      createdAt: startedAt.minus({ hours: 3 }),
    },
    { client }
  )
  const all = results(printed.second)
  const run = { attemptId: attempt.id, status: 'done' as const, language, tries: 1 }
  await CodingRun.createMany(
    [
      {
        ...run,
        kind: 'run',
        code: first,
        visibleResults: results(printed.first),
        startedAt: startedAt.plus({ minutes: 9 }),
        createdAt: startedAt.plus({ minutes: 9 }),
      },
      {
        ...run,
        kind: 'run',
        code: second,
        visibleResults: all.slice(0, 2),
        startedAt: startedAt.plus({ minutes: 14 }),
        createdAt: startedAt.plus({ minutes: 14 }),
      },
      {
        ...run,
        kind: 'final',
        code: second,
        visibleResults: all.slice(0, 2),
        hiddenResults: all.slice(2),
        startedAt: finishedAt,
        createdAt: finishedAt,
      },
    ],
    { client }
  )
}
