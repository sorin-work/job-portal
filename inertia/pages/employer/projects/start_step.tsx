import { Link, useForm } from '@inertiajs/react'
import type { FormEvent, ReactNode } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'
import type { StepLine } from '~/components/project_start'
import {
  DOCUMENT_KEEP_DAYS,
  NO_IDENTITY_DOCUMENTS,
  STEP_KINDS,
  STEP_LIMITS,
  isText,
  soundsLikeIdentity,
  type StepKind,
  type TickedBy,
} from '@domain/project_start'

type Props = {
  project: { id: number; title: string }
  step: (StepLine & { body: string; revision: number; html: string | null }) | null
  ready: number
  through: number
  tests: Array<{ id: number; name: string; minutes: number; questionCount: number }>
  /** Whether this site offers the check that is there instead of a passport. */
  identityChecks: boolean
}

const ABOUT: Record<StepKind, string> = {
  read: 'They read it here and say so.',
  sign: 'They tick that they agree and type their name.',
  test: 'One of this site. A pass from before counts.',
  document: 'A PDF or a picture that you check.',
  todo: 'Something outside this site, ticked by them or by you.',
}

const people = (count: number) => (count === 1 ? 'One person' : `${count} people`)

/** Nothing is chosen to begin with: this is for the team to decide. */
function Decision(props: {
  name: string
  legend: string
  value: boolean | undefined
  onChange: (value: boolean) => void
  yes: string
  no: string
  error?: string
}) {
  const { name, legend, value, onChange, error } = props
  const option = (chosen: boolean, label: string) => (
    <label className="flex items-start gap-2">
      <input
        type="radio"
        name={name}
        className="mt-1"
        checked={value === chosen}
        onChange={() => onChange(chosen)}
        aria-describedby={error ? `${name}-error` : undefined}
      />
      {label}
    </label>
  )
  return (
    <fieldset className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm">
      <legend className="sr-only">{legend}</legend>
      <p className="font-medium">{legend}</p>
      {option(true, props.yes)}
      {option(false, props.no)}
      {error ? (
        <p id={`${name}-error`} className="text-red-700">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

const Hint = ({ children }: { children: ReactNode }) => (
  <div className="space-y-1 text-sm text-slate-600">{children}</div>
)

function DocumentHint({ words, identityChecks }: { words: string; identityChecks: boolean }) {
  const instead = identityChecks
    ? 'The identity check of this site is there for that: candidates do it from their profile, and you see on the application that somebody was checked, without a copy of the document.'
    : 'This copy of the site offers no identity check, so arrange that outside of it.'
  return (
    <>
      <Hint>
        <p>
          <strong>{NO_IDENTITY_DOCUMENTS}</strong> {instead}
        </p>
        <p>
          Ask only for what you need for this project, and say what may be blacked out. Only people
          who manage projects can open the file. It is deleted at once when you do not accept it or
          the person leaves, {DOCUMENT_KEEP_DAYS} days after you accepted it, and when the project
          is over.
        </p>
      </Hint>
      {soundsLikeIdentity(words) ? (
        <Alert kind="error">
          This sounds like an identity document. Please do not ask for one here.
        </Alert>
      ) : null}
    </>
  )
}

/** One step of the list: a new one, or another text for one that is there. */
export default function StepForm({ project, step, ready, through, tests, identityChecks }: Props) {
  const base = `/employer/projects/${project.id}/start`
  const form = useForm({
    kind: step?.kind ?? ('read' as StepKind),
    title: step?.title ?? '',
    body: step?.body ?? '',
    skillTestId: '' as number | '',
    tickedBy: (step?.tickedBy ?? 'person') as TickedBy,
    forReady: undefined as boolean | undefined,
    again: undefined as boolean | undefined,
    revision: step?.revision ?? 1,
  })
  const { data, errors, setData } = form
  const text = isText(data.kind)
  const changed = !step || data.title.trim() !== step.title || data.body.trim() !== step.body
  // The number may have changed since the page was opened; the server says so then.
  const asksReady = !step && (ready > 0 || !!errors.forReady)
  const asksAgain = step !== null && text && changed && (through > 0 || !!errors.again)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (step) {
      form.transform(({ title, body, again }) => ({ title, body, again, revision: step.revision }))
      form.put(`${base}/steps/${step.id}`)
      return
    }
    form.transform(({ kind, title, body, skillTestId, tickedBy, forReady }) => ({
      kind,
      title,
      body,
      forReady,
      ...(kind === 'test' ? { skillTestId } : {}),
      ...(kind === 'todo' ? { tickedBy } : {}),
    }))
    form.post(`${base}/steps`)
  }

  return (
    <AppLayout title={step ? `Edit: ${step.title}` : 'Add a step'}>
      <Link href={base} className="text-sm break-words text-brand-700 hover:underline">
        Before the start of {project.title}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">{step ? 'Edit a step' : 'Add a step'}</h1>
      <Card>
        <form onSubmit={submit} className="space-y-5">
          {step ? (
            <p className="text-sm text-slate-600">
              {STEP_KINDS[step.kind]}
              {step.test ? `: ${step.test}` : ''}. For another kind, remove this step and add one.
            </p>
          ) : (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-700">What is it?</legend>
              <div className="space-y-2 text-sm">
                {(Object.keys(STEP_KINDS) as StepKind[]).map((kind) => (
                  <label key={kind} className="flex items-start gap-2">
                    <input
                      type="radio"
                      name="kind"
                      className="mt-1"
                      checked={data.kind === kind}
                      onChange={() => setData('kind', kind)}
                    />
                    <span>
                      <span className="font-medium">{STEP_KINDS[kind]}</span>
                      <span className="text-slate-600">. {ABOUT[kind]}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Field label="Title" name="title" error={errors.title}>
            <TextInput
              name="title"
              maxLength={STEP_LIMITS.title}
              value={data.title}
              onChange={(event) => setData('title', event.target.value)}
              aria-describedby={errors.title ? 'title-error' : undefined}
              required
            />
          </Field>
          {!step && data.kind === 'test' ? (
            tests.length ? (
              <Field label="Test" name="skillTestId" error={errors.skillTestId}>
                <Select
                  name="skillTestId"
                  value={data.skillTestId}
                  onChange={(event) =>
                    setData('skillTestId', event.target.value ? Number(event.target.value) : '')
                  }
                  required
                >
                  <option value="">Choose a test</option>
                  {tests.map((test) => (
                    <option key={test.id} value={test.id}>
                      {test.name}, {test.questionCount} questions, {test.minutes} minutes
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Alert kind="info">There is no test on this site that you could add.</Alert>
            )
          ) : null}
          {data.kind === 'test' ? (
            <Hint>
              <p>
                It is done when somebody has passed the test and shows the result to companies.
                Until then you read "Not done yet", whatever the reason is. After a try that did not
                work out people have to wait 30 days for the next one, so think of a first day that
                is far enough away, or say for one person that it is not needed.
              </p>
            </Hint>
          ) : null}
          <Field
            label={text ? 'Text' : 'What people should know about it (optional)'}
            name="body"
            error={errors.body}
            hint={
              text ? 'Markdown: ## for a heading, - for a list, ** around bold text.' : undefined
            }
          >
            <TextArea
              name="body"
              rows={text ? 16 : 4}
              maxLength={text ? STEP_LIMITS.text : STEP_LIMITS.note}
              value={data.body}
              onChange={(event) => setData('body', event.target.value)}
              aria-describedby={errors.body ? 'body-error' : undefined}
              required={text}
            />
          </Field>
          {step?.html ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-700">
                As people read it now, before your changes
              </summary>
              <div
                className="prose-job mt-3 space-y-3 rounded-md border border-slate-200 p-4 break-words text-slate-800"
                dangerouslySetInnerHTML={{ __html: step.html }}
              />
            </details>
          ) : null}
          {data.kind === 'sign' ? (
            <Hint>
              <p>
                Signing here is a tick and a typed name: a simple electronic acceptance and not a
                qualified electronic signature. Some contracts need one, or paper. We do not check
                whether your text is lawful or complete.
              </p>
            </Hint>
          ) : null}
          {data.kind === 'document' ? (
            <DocumentHint words={`${data.title} ${data.body}`} identityChecks={identityChecks} />
          ) : null}
          {!step && data.kind === 'todo' ? (
            <Field label="Who does it and ticks it" name="tickedBy" error={errors.tickedBy}>
              <Select
                name="tickedBy"
                value={data.tickedBy}
                onChange={(event) => setData('tickedBy', event.target.value as TickedBy)}
              >
                <option value="person">The person</option>
                <option value="company">Your team, for each person</option>
              </Select>
            </Field>
          ) : null}
          {asksReady ? (
            <Decision
              name="forReady"
              legend={`${ready ? `${people(ready)} ${ready === 1 ? 'is' : 'are'}` : 'Somebody is'} ready already. Do they have to do this as well?`}
              yes="Yes. They are not ready any more until it is done, and get an email."
              no="No, only everybody else."
              value={data.forReady}
              onChange={(value) => setData('forReady', value)}
              error={errors.forReady}
            />
          ) : null}
          {asksAgain ? (
            <Decision
              name="again"
              legend={`${through ? `${people(through)} ${through === 1 ? 'has' : 'have'}` : 'Somebody has'} ${data.kind === 'sign' ? 'signed' : 'read'} the text as it was. Does that still count?`}
              yes={`No. They have to ${data.kind === 'sign' ? 'sign' : 'read'} the new text as well, and get an email if they had nothing else left to do.`}
              no="Yes. Only those who are not through with it yet get the new text."
              value={data.again}
              onChange={(value) => setData('again', value)}
              error={errors.again}
            />
          ) : null}
          {asksAgain && data.kind === 'sign' ? (
            <Hint>
              <p>What was signed is kept as it was signed, whatever you choose.</p>
            </Hint>
          ) : null}
          <div className="flex gap-3">
            <Button
              disabled={
                form.processing ||
                (asksReady && data.forReady === undefined) ||
                (asksAgain && data.again === undefined)
              }
            >
              Save
            </Button>
            <Link
              href={base}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </AppLayout>
  )
}
