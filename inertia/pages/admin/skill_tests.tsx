import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import SkillTestFields, { skillTestForm, type BankTest } from '~/components/skill_test_fields'
import { Button, Card } from '~/components/ui'

function stateOf(test: BankTest) {
  if (!test.enabled) return 'Switched off'
  if (test.active < test.questionCount) {
    return `Not offered: a test has ${test.questionCount} questions, and there are ${test.active}`
  }
  return 'Offered'
}

export default function AdminSkillTests({ tests }: { tests: BankTest[] }) {
  const form = useForm(skillTestForm(null))

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/admin/skill-tests')
  }

  return (
    <AppLayout title="Skill tests" wide>
      <AdminNav />
      <h1 className="mb-2 text-2xl font-semibold">Skill tests</h1>
      <p className="mb-6 text-sm text-slate-600">
        The questions candidates get. How somebody did is only for them, so there are no results
        here, not even as numbers.
      </p>
      <Card className="mb-6">
        {tests.length ? (
          <ul className="divide-y divide-slate-100">
            {tests.map((test) => (
              <li key={test.id} className="flex flex-wrap justify-between gap-x-4 py-3 text-sm">
                <Link
                  href={`/admin/skill-tests/${test.id}`}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {test.name}
                </Link>
                <span className="text-slate-600">
                  {stateOf(test)} · {test.active} questions
                  {test.retired ? `, ${test.retired} retired` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">No tests yet. Add one per skill.</p>
        )}
      </Card>
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <h2 className="text-lg font-semibold">Add a test</h2>
          <SkillTestFields form={form} />
          <Button disabled={form.processing}>Add test</Button>
        </form>
      </Card>
    </AppLayout>
  )
}
