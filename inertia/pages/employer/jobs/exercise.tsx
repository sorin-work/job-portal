import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import CodeEditor from '~/components/code_editor'
import {
  CODE_LANGUAGES,
  CODE_LANGUAGE_KEYS,
  CODE_MAX,
  DEFAULT_STARTERS,
  EXERCISE_MINUTES,
  EXERCISE_TEXT_MAX,
  HIDDEN_TESTS_MAX,
  TEST_NAME_MAX,
  TEST_TEXT_MAX,
  VISIBLE_TESTS,
  type CodeLanguage,
  type ExerciseCopy,
  type ExerciseTest,
} from '@domain/coding'

type Test = { name: string; input: string; expected: string }

const toForm = (tests: ExerciseTest[]): Test[] =>
  tests.map(({ name, input, expected }) => ({ name: name ?? '', input, expected }))

function TestsEditor(props: {
  name: 'visibleTests' | 'hiddenTests'
  label: string
  value: Test[]
  min: number
  max: number
  onChange: (value: Test[]) => void
  errors: Record<string, string>
}) {
  const { name, label, value, onChange, errors } = props
  const set = (index: number, patch: Partial<Test>) =>
    onChange(value.map((test, i) => (i === index ? { ...test, ...patch } : test)))

  return (
    <div className="space-y-3">
      {value.map((test, index) => {
        const field = (part: string) => `${name}.${index}.${part}`
        return (
          <fieldset key={index} className="space-y-3 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">
              {label} {index + 1}
            </legend>
            <Field label="Name (optional)" name={field('name')} error={errors[field('name')]}>
              <TextInput
                name={field('name')}
                maxLength={TEST_NAME_MAX}
                value={test.name}
                onChange={(event) => set(index, { name: event.target.value })}
              />
            </Field>
            <div className="grid gap-3 md:grid-cols-2">
              {(['input', 'expected'] as const).map((part) => (
                <Field
                  key={part}
                  label={part === 'input' ? 'Input' : 'Expected output'}
                  name={field(part)}
                  error={errors[field(part)]}
                >
                  <TextArea
                    name={field(part)}
                    rows={4}
                    maxLength={TEST_TEXT_MAX}
                    spellCheck={false}
                    className="font-mono"
                    value={test[part]}
                    onChange={(event) => set(index, { [part]: event.target.value })}
                  />
                </Field>
              ))}
            </div>
            {value.length > props.min ? (
              <div className="text-right">
                <Button
                  type="button"
                  variant="link"
                  aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </div>
            ) : null}
          </fieldset>
        )
      })}
      {errors[name] ? <p className="text-sm text-red-700">{errors[name]}</p> : null}
      {value.length < props.max ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => onChange([...value, { name: '', input: '', expected: '' }])}
        >
          Add {label.toLowerCase()}
        </Button>
      ) : null}
    </div>
  )
}

type Props = {
  job: { id: number; title: string }
  saved: boolean
  available: boolean
  exercise: ExerciseCopy & { enabled: boolean }
}

export default function CodingExercisePage({ job, saved, available, exercise }: Props) {
  const form = useForm({
    enabled: exercise.enabled,
    text: exercise.text,
    languages: exercise.languages as CodeLanguage[],
    starters: { ...DEFAULT_STARTERS, ...exercise.starters } as Record<CodeLanguage, string>,
    visibleTests: toForm(exercise.visibleTests),
    hiddenTests: toForm(exercise.hiddenTests),
    minutes: String(exercise.minutes),
  })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({ ...data, minutes: Number(data.minutes) }))
    form.put(`/employer/jobs/${job.id}/exercise`, {
      preserveScroll: true,
      onSuccess: () => form.setDefaults(),
    })
  }

  return (
    <AppLayout title={`Coding exercise: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Coding exercise</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        A small task that you send to single applicants. They write and run code in the browser and
        hand it in. You read the code, the results of your tests and every run before that. Results
        are something to talk about: they move or reject nobody.
      </p>

      {available ? null : (
        <div className="mb-6">
          <Alert kind="info">
            No code runner is set up on this site, so exercises cannot be sent or started right now.
          </Alert>
        </div>
      )}
      {Object.keys(errors).length ? (
        <div className="mb-6">
          <Alert kind="error">Not saved. Please look at the fields marked below.</Alert>
        </div>
      ) : null}

      <form onSubmit={submit} className="space-y-6">
        <Card className="text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.data.enabled}
              onChange={(event) => form.setData('enabled', event.target.checked)}
            />
            <span>
              <span className="font-medium">The exercise is on</span>
              <span className="block text-slate-500">
                Off stops new invitations and those not started yet. Whoever has started goes on.
              </span>
            </span>
          </label>
        </Card>

        <Card className="space-y-4">
          <Field
            label="The task"
            name="text"
            error={errors.text}
            hint="Markdown works. Say what the input looks like and what to print. Candidates see it once they start. Keep it to something you would ask in person: this is unpaid time."
          >
            <TextArea
              name="text"
              rows={10}
              maxLength={EXERCISE_TEXT_MAX}
              value={form.data.text}
              onChange={(event) => form.setData('text', event.target.value)}
              required
            />
          </Field>
          <Field
            label="Time limit (minutes)"
            name="minutes"
            error={errors.minutes}
            hint="From the start, in one go. The clock stands still while code is running."
          >
            <TextInput
              name="minutes"
              type="number"
              className="max-w-32"
              min={EXERCISE_MINUTES.min}
              max={EXERCISE_MINUTES.max}
              value={form.data.minutes}
              onChange={(event) => form.setData('minutes', event.target.value)}
              required
            />
          </Field>
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Example tests</h2>
          <p className="mb-4 text-xs text-slate-500">
            The program reads the input from its standard input, and what it prints has to be the
            expected output. Spaces at the end of a line do not matter. Candidates see these tests
            and can run them.
          </p>
          <TestsEditor
            name="visibleTests"
            label="Example"
            value={form.data.visibleTests}
            min={VISIBLE_TESTS.min}
            max={VISIBLE_TESTS.max}
            onChange={(tests) => form.setData('visibleTests', tests)}
            errors={errors}
          />
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Hidden tests</h2>
          <p className="mb-4 text-xs text-slate-500">
            Run once, on what is handed in. Candidates are told that there are some, and never see
            them or their results. Use them for the cases the text mentions but no example shows.
          </p>
          <TestsEditor
            name="hiddenTests"
            label="Hidden test"
            value={form.data.hiddenTests}
            min={0}
            max={HIDDEN_TESTS_MAX}
            onChange={(tests) => form.setData('hiddenTests', tests)}
            errors={errors}
          />
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Languages</h2>
          <p className="mb-4 text-xs text-slate-500">
            The candidate chooses one of them and starts with the code below. Only what comes with
            the language can be used.
          </p>
          {errors.languages ? (
            <p className="mb-3 text-sm text-red-700">{errors.languages}</p>
          ) : null}
          <div className="space-y-6">
            {CODE_LANGUAGE_KEYS.map((key) => {
              const on = form.data.languages.includes(key)
              return (
                <div key={key} className="space-y-3">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(event) =>
                        form.setData(
                          'languages',
                          CODE_LANGUAGE_KEYS.filter((other) =>
                            other === key
                              ? event.target.checked
                              : form.data.languages.includes(other)
                          )
                        )
                      }
                    />
                    {CODE_LANGUAGES[key]}
                  </label>
                  {on ? (
                    <CodeEditor
                      id={`starters.${key}`}
                      label={`Starter code in ${CODE_LANGUAGES[key]}`}
                      language={key}
                      rows={8}
                      maxLength={CODE_MAX}
                      value={form.data.starters[key]}
                      onChange={(code) =>
                        form.setData('starters', { ...form.data.starters, [key]: code })
                      }
                    />
                  ) : null}
                </div>
              )
            })}
          </div>
        </Card>

        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={form.processing}>Save</Button>
          {saved && available ? (
            form.isDirty ? (
              <span className="text-sm text-slate-500">Save first to try it out.</span>
            ) : (
              <Link
                href={`/employer/jobs/${job.id}/exercise/trial`}
                className="text-sm font-medium text-brand-700 underline"
              >
                Try it with your own solution
              </Link>
            )
          ) : null}
        </div>
      </form>
    </AppLayout>
  )
}
