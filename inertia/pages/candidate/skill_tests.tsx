import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Card } from '~/components/ui'
import { testState, type SkillTestInfo } from '~/components/skill_tests_card'

export default function SkillTests({ tests }: { tests: SkillTestInfo[] }) {
  const mine = tests.filter((test) => test.onProfile)
  const others = tests.filter((test) => !test.onProfile)
  return (
    <AppLayout title="Skill tests">
      <Link href="/profile" className="text-sm text-brand-700 hover:underline">
        Your profile
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">Skill tests</h1>
      <p className="mb-6 text-sm text-slate-600">
        One test counts for all your applications, for a year. Only you see how it went. If you
        pass, you choose whether companies see that.
      </p>
      {tests.length ? null : <p className="text-slate-700">There are no tests at the moment.</p>}
      <TestList title="For skills on your profile" tests={mine} />
      <TestList title={mine.length ? 'Other tests' : 'Tests'} tests={others} />
    </AppLayout>
  )
}

function TestList({ title, tests }: { title: string; tests: SkillTestInfo[] }) {
  if (!tests.length) return null
  return (
    <Card className="mb-6">
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-2 divide-y divide-slate-100">
        {tests.map((test) => (
          <li key={test.id} className="py-3">
            <Link
              href={`/skill-tests/${test.id}`}
              className="font-medium text-brand-700 hover:underline"
            >
              {test.name}
            </Link>
            <p className="text-sm text-slate-600">{testState(test)}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}
