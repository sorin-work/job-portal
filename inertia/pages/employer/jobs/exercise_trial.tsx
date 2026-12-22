import { Link } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select } from '~/components/ui'
import CodeEditor from '~/components/code_editor'
import TestResults, { joinResults } from '~/components/test_results'
import { PostFailed, postJson } from '~/lib/post_json'
import {
  CODE_LANGUAGES,
  CODE_MAX,
  passedOf,
  type CodeLanguage,
  type ExerciseTest,
  type TestResult,
} from '@domain/coding'

type Results = { visible: TestResult[]; hidden: TestResult[] }

type Props = {
  job: { id: number; title: string }
  exercise: {
    html: string
    languages: CodeLanguage[]
    starters: Partial<Record<CodeLanguage, string>>
    visibleTests: ExerciseTest[]
    hiddenTests: ExerciseTest[]
  }
}

/** The team's own solution against all tests. Nothing here is stored. */
export default function ExerciseTrial({ job, exercise }: Props) {
  const [language, setLanguage] = useState(exercise.languages[0])
  const [codes, setCodes] = useState(exercise.starters)
  const [results, setResults] = useState<Results | null>(null)
  const [running, setRunning] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const code = codes[language] ?? ''

  async function run() {
    setRunning(true)
    setProblem(null)
    try {
      setResults(
        await postJson<Results>(`/employer/jobs/${job.id}/exercise/trial`, { language, code })
      )
    } catch (error) {
      setProblem((error instanceof PostFailed && error.shown) || 'That did not work. Try again.')
    }
    setRunning(false)
  }

  const all = results ? [...results.visible, ...results.hidden] : null
  return (
    <AppLayout title={`Try the exercise: ${job.title}`} wide>
      <Link
        href={`/employer/jobs/${job.id}/exercise`}
        className="text-sm text-brand-700 hover:underline"
      >
        Coding exercise
      </Link>
      <h1 className="text-2xl font-semibold">Try it with your own solution</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        If your own solution does not pass, a candidate&rsquo;s cannot either. This runs all tests,
        the hidden ones too, and stores nothing.
      </p>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Card>
            <h2 className="mb-2 font-semibold">The task</h2>
            <div
              className="prose-job space-y-3 text-sm text-slate-800 [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-slate-100 [&_pre]:p-3"
              dangerouslySetInnerHTML={{ __html: exercise.html }}
            />
          </Card>
        </div>
        <div className="space-y-4 lg:col-span-3">
          {problem ? <Alert kind="error">{problem}</Alert> : null}
          <Card className="space-y-4">
            <Field label="Language" name="language">
              <Select
                name="language"
                className="max-w-48"
                value={language}
                disabled={running}
                onChange={(event) => setLanguage(event.target.value as CodeLanguage)}
              >
                {exercise.languages.map((key) => (
                  <option key={key} value={key}>
                    {CODE_LANGUAGES[key]}
                  </option>
                ))}
              </Select>
            </Field>
            <CodeEditor
              key={language}
              id="code"
              label={`Your ${CODE_LANGUAGES[language]} code`}
              language={language}
              value={code}
              onChange={(text) => setCodes((before) => ({ ...before, [language]: text }))}
              readOnly={running}
              maxLength={CODE_MAX}
            />
            <Button type="button" disabled={running || !code.trim()} onClick={() => void run()}>
              {running ? 'Running…' : 'Run all tests'}
            </Button>
          </Card>
          <Card className="space-y-4">
            <p role="status" className="text-sm text-slate-600">
              {all ? `${passedOf(all)} of ${all.length} tests passed.` : 'Not run yet.'}
            </p>
            <TestResults
              label="Example"
              tests={joinResults(exercise.visibleTests, results?.visible ?? null)}
            />
            {exercise.hiddenTests.length ? (
              <>
                <h2 className="font-semibold">Hidden tests</h2>
                <TestResults
                  label="Hidden test"
                  tests={joinResults(exercise.hiddenTests, results?.hidden ?? null)}
                />
              </>
            ) : null}
          </Card>
        </div>
      </div>
    </AppLayout>
  )
}
