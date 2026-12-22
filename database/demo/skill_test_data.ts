import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import SkillTestAttempt from '#models/skill_test_attempt'
import User from '#models/user'
import { makeSnapshot } from '#domain/profile'
import { validUntil } from '#domain/skill_tests'
import { loadStructuredProfile } from '#services/profile_service'
import { addQuestions, createTest } from '#services/skill_bank_service'

type DemoQuestion = { ask: string; right: string[]; wrong: string[] }

const typescript: DemoQuestion[] = [
  {
    ask: 'What is the type of `size`?\n```\nconst size = "large"\n```',
    right: ['`"large"`'],
    wrong: ['`string`', '`any`', '`unknown`'],
  },
  {
    ask: 'Which type takes every value, but lets you do almost nothing with it until you have checked what it is?',
    right: ['`unknown`'],
    wrong: ['`any`', '`never`', '`void`'],
  },
  {
    ask: 'What is `keyof User`?\n```\ntype User = { id: number; name: string }\n```',
    right: ['`"id" | "name"`'],
    wrong: ['`number | string`', '`string[]`', '`"id" & "name"`'],
  },
  {
    ask: 'What is left of an `interface` when the program runs?',
    right: ['Nothing, it only exists for the compiler'],
    wrong: [
      'An object with the names of its properties',
      'A class without methods',
      'A check of every object that is assigned to it',
    ],
  },
  {
    ask: 'What does `[1, 2, 10].sort()` return?',
    right: ['`[1, 10, 2]`'],
    wrong: ['`[1, 2, 10]`', '`[10, 2, 1]`', 'It throws, because there is no compare function'],
  },
  {
    ask: 'For which values of `a` does `a ?? "none"` give `"none"`?',
    right: ['`null`', '`undefined`'],
    wrong: ['`0`', '`""`', '`false`'],
  },
  {
    ask: '`value` has the type `string | number`. After which conditions does TypeScript know inside the `if` that it is a string?',
    right: [
      '`typeof value === "string"`',
      '`isText(value)`, declared as `isText(v: unknown): v is string`',
    ],
    wrong: [
      '`isText(value)`, declared as `isText(v: unknown): boolean`',
      '`Boolean(value as string)`',
    ],
  },
  {
    ask: 'Three promises go into `Promise.all`, and one of them rejects. What happens?',
    right: ['The promise it returned rejects with that reason'],
    wrong: [
      'It resolves with `undefined` in that place',
      'It resolves with the results of the other two',
      'It never settles',
    ],
  },
  {
    ask: 'What does `readonly` on a property do while the program runs?',
    right: ['Nothing, only the compiler checks it'],
    wrong: [
      'Writing to the property throws an error',
      'Writing to the property is silently ignored',
      'It freezes the object, like `Object.freeze`',
    ],
  },
  {
    ask: 'Which values fit the type `Record<"min" | "max", number>`?',
    right: ['`{ min: 1, max: 5 }`'],
    wrong: ['`{ min: 1 }`', '`{}`', '`["min", "max"]`'],
  },
  {
    ask: 'What is the type of `shape` in the `default` branch?\n```\nfunction area(shape: "circle" | "square") {\n  switch (shape) {\n    case "circle": return 1\n    case "square": return 2\n    default: return shape\n  }\n}\n```',
    right: ['`never`'],
    wrong: ['`string`', '`"circle" | "square"`', '`undefined`'],
  },
  {
    ask: 'Which of these calls does the compiler refuse?\n```\nfunction greet(user: { name: string }) {}\nconst kim = { name: "Kim", age: 30 }\n```',
    right: ['`greet({ name: "Kim", age: 30 })`'],
    wrong: ['`greet(kim)`', '`greet({ name: "Kim" })`', '`greet({ ...kim })`'],
  },
]

const postgresql: DemoQuestion[] = [
  {
    ask: 'What does `SELECT NULL = NULL` return?',
    right: ['`NULL`'],
    wrong: ['`true`', '`false`', 'An error'],
  },
  {
    ask: 'What does `count(phone)` count?',
    right: ['The rows in which `phone` is not null'],
    wrong: ['All rows', 'The different values of `phone`', 'The rows in which `phone` is null'],
  },
  {
    ask: 'Customers without orders are to be in the result as well. Which join does that?\n```\nSELECT customers.name, orders.id\nFROM customers ... JOIN orders ON orders.customer_id = customers.id\n```',
    right: ['`LEFT JOIN`'],
    wrong: ['`INNER JOIN`', '`RIGHT JOIN`', '`CROSS JOIN` (without the `ON`)'],
  },
  {
    ask: 'Where does a condition on `count(*)` of each group belong?',
    right: ['In `HAVING`'],
    wrong: ['In `WHERE`', 'In `ORDER BY`', 'In `GROUP BY`'],
  },
  {
    ask: 'Which kind of index helps a query for `data @> \'{"color": "red"}\'` on a `jsonb` column?',
    right: ['GIN'],
    wrong: ['B-tree', 'BRIN', 'Hash'],
  },
  {
    ask: "What does a `timestamptz` column keep of `'2026-03-01 12:00+05'`?",
    right: ['The moment, but not that it was given with +05'],
    wrong: ['The moment and the offset +05', 'Only 12:00, without the offset', 'Only the date'],
  },
  {
    ask: 'The table has the ids 1, 2 and 3. How many rows does this return?\n```\nSELECT * FROM items WHERE id NOT IN (1, NULL)\n```',
    right: ['0'],
    wrong: ['1', '2', '3'],
  },
  {
    ask: 'Another transaction has updated a row and has not committed yet. Which of these have to wait for it, with the default settings?',
    right: ['`UPDATE` of the same row', '`SELECT ... FOR UPDATE` of the same row'],
    wrong: ['`SELECT` of the same row', '`UPDATE` of another row'],
  },
  {
    ask: 'What does `INSERT ... ON CONFLICT (email) DO NOTHING` need?',
    right: ['A unique index or constraint on `email`'],
    wrong: ['Any index on `email`', 'A foreign key on `email`', 'Nothing special'],
  },
  {
    ask: 'What does `EXPLAIN ANALYZE` do that `EXPLAIN` alone does not?',
    right: ['It runs the query and shows the real times'],
    wrong: [
      'It updates the statistics of the tables',
      'It suggests indexes that are missing',
      'It looks for mistakes in the query without running it',
    ],
  },
  {
    ask: 'A statement fails in the middle of a transaction, and there is no savepoint. What happens to the statements after it?',
    right: ['They are refused until the transaction is rolled back'],
    wrong: [
      'They run as usual',
      'They run in a new transaction',
      'They wait until the first one works',
    ],
  },
  {
    ask: 'What is true for every primary key?',
    right: ['Its values are unique', 'None of its columns can be null'],
    wrong: ['It is a number', 'It is a single column'],
  },
]

/** Written for this demo. Six of twelve, so a second try has all other ones. */
export const demoSkillTests = [
  { name: 'TypeScript', questions: typescript },
  { name: 'PostgreSQL', questions: postgresql },
].map(({ name, questions }) => ({
  name,
  questions: questions.map(({ ask, right, wrong }) => ({
    prompt: ask,
    options: [
      ...right.map((text) => ({ text, right: true })),
      ...wrong.map((text) => ({ text, right: false })),
    ],
  })),
}))

/**
 * Two tests to take, and one applicant who passed one and shows it, so the
 * applicants of the backend advert have a badge among them.
 */
export async function seedSkillTests(trx: TransactionClientContract) {
  const rules = { enabled: true, questionCount: 6, minutes: 5, passPercent: 70 }
  for (const { name, questions } of demoSkillTests) {
    const test = await createTest({ name, ...rules }, trx)
    await addQuestions(test.id, questions, trx)
    if (name !== 'PostgreSQL') continue

    const priya = await User.query({ client: trx })
      .where('email', 'priya.nair@example.com')
      .firstOrFail()
    const drawn = await test.related('questions').query().useTransaction(trx).limit(6)
    const finishedAt = DateTime.now().minus({ months: 2 })
    await SkillTestAttempt.create(
      {
        userId: priya.id,
        skillTestId: test.id,
        status: 'passed',
        startedAt: finishedAt.minus({ minutes: 4 }),
        endsAt: finishedAt.plus({ minutes: 1 }),
        finishedAt,
        questionIds: drawn.map((question) => question.id),
        needed: test.needed,
        correct: 5,
        validUntil: DateTime.fromJSDate(validUntil(finishedAt.toJSDate())),
        shownAt: finishedAt,
      },
      { client: trx }
    )
    const profileSnapshot = makeSnapshot(await loadStructuredProfile(priya.id, trx))
    const applications = await Application.query({ client: trx }).where('candidate_id', priya.id)
    for (const application of applications) {
      await application.merge({ profileSnapshot }).save()
    }
  }
}
