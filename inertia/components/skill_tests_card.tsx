import { Link } from '@inertiajs/react'
import { Card } from '~/components/ui'
import type { SkillTestStatus } from '@domain/skill_tests'

export type SkillTestInfo = {
  id: number
  name: string
  minutes: number
  questionCount: number
  needed: number
  offered: boolean
  onProfile: boolean
  running: boolean
  /** Not before this moment; null when nothing is in the way. */
  startFrom: string | null
  /** Of the newest valid result. */
  validUntil: string | null
  shown: boolean
  shownIsOlder: boolean
  results: Array<{
    id: number
    status: Exclude<SkillTestStatus, 'running'>
    correct: number
    total: number
    needed: number
    finishedAt: string
    validUntil: string | null
  }>
}

export const formatDay = (iso: string) => new Date(iso).toLocaleDateString()

/** Where a test stands, in a few words, for the candidate only. */
export function testState(test: SkillTestInfo) {
  if (test.running) return 'Running now'
  if (test.validUntil) {
    return `Passed, valid until ${formatDay(test.validUntil)}. ${
      test.shown ? 'Companies see it.' : 'Only you see it.'
    }`
  }
  if (test.startFrom) return `You can take it again from ${formatDay(test.startFrom)}.`
  if (!test.offered) return 'Not offered at the moment.'
  return `${test.questionCount} questions, ${test.minutes} minutes`
}

/** On the profile: the tests for skills that are on it. */
export default function SkillTestsCard({ tests }: { tests: SkillTestInfo[] }) {
  if (!tests.length) return null
  const mine = tests.filter((test) => test.onProfile)
  return (
    <Card className="mt-6">
      <h2 className="text-lg font-semibold">Skill tests</h2>
      <p className="text-sm text-slate-600">
        Take a test once and use it for every application. Only you see how it went. If you pass,
        you choose whether companies see that.
      </p>
      {mine.length ? (
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {mine.map((test) => (
            <li key={test.id} className="flex flex-wrap justify-between gap-x-4 py-2">
              <Link href={`/skill-tests/${test.id}`} className="text-brand-700 underline">
                {test.name}
              </Link>
              <span className="text-slate-600">{testState(test)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-sm">
        <Link href="/skill-tests" className="text-brand-700 underline">
          All skill tests
        </Link>
      </p>
    </Card>
  )
}
