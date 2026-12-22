import { cx } from '~/components/ui'
import { RESULT_LABELS, type ExerciseTest, type TestResult } from '@domain/coding'

export type ShownTest = ExerciseTest & { result: TestResult | null }

export const joinResults = (tests: ExerciseTest[], results: TestResult[] | null): ShownTest[] =>
  tests.map((test, index) => ({ ...test, result: results?.[index] ?? null }))

function Text({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd>
        <pre className="max-h-48 overflow-auto rounded bg-slate-50 p-2 font-mono text-xs text-slate-900">
          {text === '' ? <span className="text-slate-500 italic">(nothing)</span> : text}
        </pre>
      </dd>
    </div>
  )
}

/** Tests with what came of them. Plain text throughout: output is a stranger's. */
export default function TestResults(props: { tests: ShownTest[]; label: string }) {
  return (
    <ol className="space-y-3">
      {props.tests.map((test, index) => {
        const { result } = test
        const passed = result?.status === 'passed'
        return (
          <li key={index} className="rounded-md border border-slate-200 p-3">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-slate-800">
                {test.name || `${props.label} ${index + 1}`}
              </span>
              {result ? (
                <span className={cx('font-medium', passed ? 'text-green-800' : 'text-amber-800')}>
                  {RESULT_LABELS[result.status]}
                  {result.status === 'skipped' ? null : (
                    <span className="font-normal text-slate-500"> · {result.ms} ms</span>
                  )}
                </span>
              ) : null}
            </div>
            <dl className="grid gap-3 md:grid-cols-2">
              <Text label="Input" text={test.input} />
              <Text label="Expected output" text={test.expected} />
              {result && !passed && result.status !== 'skipped' ? (
                <Text label="Output of the program" text={result.output} />
              ) : null}
              {result?.errors ? <Text label="Error messages" text={result.errors} /> : null}
            </dl>
          </li>
        )
      })}
    </ol>
  )
}
