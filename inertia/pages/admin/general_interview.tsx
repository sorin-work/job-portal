import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import { TopicsEditor } from '~/pages/employer/jobs/interview'
import {
  INTERVIEW_MINUTES,
  INTERVIEW_QUESTIONS,
  INTERVIEW_TOPICS,
  type InterviewGuideCopy,
} from '@domain/interview'

type Props = {
  field: string
  label: string
  version: number
  guide: InterviewGuideCopy & { enabled: boolean }
  versions: Array<InterviewGuideCopy & { version: number; at: string; by: string }>
}

function Versions({ versions }: { versions: Props['versions'] }) {
  if (versions.length === 0) return null
  return (
    <Card className="mt-6">
      <h2 className="mb-1 font-semibold">Versions</h2>
      <p className="mb-3 text-sm text-slate-600">
        Every interview keeps the version it was held with. Old versions cannot be changed.
      </p>
      <ul className="space-y-2 text-sm">
        {versions.map((version) => (
          <li key={version.version}>
            <details>
              <summary className="cursor-pointer">
                Version {version.version}, {new Date(version.at).toLocaleString()}, {version.by}
              </summary>
              <div className="mt-2 mb-3 border-l-2 border-slate-200 pl-3">
                <p className="text-slate-600">
                  {version.minutes} minutes, {version.maxQuestions} questions at most
                </p>
                {version.introduction ? (
                  <p className="mt-1 whitespace-pre-line">{version.introduction}</p>
                ) : null}
                <ol className="mt-1 list-decimal pl-5">
                  {version.topics.map((topic, index) => (
                    <li key={index}>
                      {topic.title}
                      {topic.lookFor ? (
                        <span className="block text-slate-500">{topic.lookFor}</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export default function AdminGeneralInterview(props: Props) {
  const { field, label, version, guide, versions } = props
  const form = useForm({
    enabled: version === 0 ? true : guide.enabled,
    introduction: guide.introduction ?? '',
    topics: guide.topics.map(({ title, lookFor }) => ({ title, lookFor: lookFor ?? '' })),
    minutes: String(guide.minutes),
    maxQuestions: String(guide.maxQuestions),
  })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      ...data,
      base: version,
      minutes: Number(data.minutes),
      maxQuestions: Number(data.maxQuestions),
    }))
    form.put(`/admin/interviews/${field}`, { preserveScroll: true })
  }

  return (
    <AppLayout title={`General interview: ${label}`}>
      <Link href="/admin/interviews" className="text-sm text-brand-700 hover:underline">
        General interviews
      </Link>
      <h1 className="text-2xl font-semibold">General interview: {label}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        {version === 0
          ? 'A suggestion to start from. Nobody can take this interview until you save it.'
          : `This is version ${version}. Changing the content makes version ${version + 1}, for interviews that start after it.`}{' '}
        Every company that a candidate shows the interview to reads the same questions, so leave out
        what matters to one company only.
      </p>
      <form onSubmit={submit} className="space-y-6">
        <Card>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.data.enabled}
              onChange={(e) => form.setData('enabled', e.target.checked)}
            />
            <span>
              <span className="font-medium">Candidates can take it</span>
              <span className="block text-slate-500">
                Off stops new ones. Those that are running go on, and those that are finished stay
                valid.
              </span>
            </span>
          </label>
        </Card>
        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Topics</h2>
          <p className="mb-4 text-xs text-slate-500">
            {INTERVIEW_TOPICS.min} to {INTERVIEW_TOPICS.max}, asked in this order. Candidates see
            them before they start. What a good answer shows is for the companies and the suggested
            scores. Leave out age, family, health, origin, religion and the like.
          </p>
          <TopicsEditor
            value={form.data.topics}
            onChange={(topics) => form.setData('topics', topics)}
            errors={errors}
          />
        </Card>
        <Card className="grid gap-4 md:grid-cols-2">
          <Field label="Time limit (minutes)" name="minutes" error={errors.minutes}>
            <TextInput
              name="minutes"
              type="number"
              min={INTERVIEW_MINUTES.min}
              max={INTERVIEW_MINUTES.max}
              value={form.data.minutes}
              onChange={(e) => form.setData('minutes', e.target.value)}
              required
            />
          </Field>
          <Field label="Questions at most" name="maxQuestions" error={errors.maxQuestions}>
            <TextInput
              name="maxQuestions"
              type="number"
              min={INTERVIEW_QUESTIONS.min}
              max={INTERVIEW_QUESTIONS.max}
              value={form.data.maxQuestions}
              onChange={(e) => form.setData('maxQuestions', e.target.value)}
              required
            />
          </Field>
          <div className="md:col-span-2">
            <Field
              label="A few words to the candidate"
              name="introduction"
              error={errors.introduction}
              hint="Optional. Shown before they start."
            >
              <TextArea
                name="introduction"
                rows={3}
                maxLength={2000}
                value={form.data.introduction}
                onChange={(e) => form.setData('introduction', e.target.value)}
              />
            </Field>
          </div>
        </Card>
        <Button disabled={form.processing}>Save</Button>
      </form>
      <Versions versions={versions} />
    </AppLayout>
  )
}
