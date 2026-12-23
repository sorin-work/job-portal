import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'
import {
  VIDEO_INVITATION_DAYS,
  VIDEO_KEEP_DAYS,
  VIDEO_QUESTIONS,
  VIDEO_QUESTION_MAX,
  VIDEO_SECONDS,
  VIDEO_SECONDS_DEFAULT,
  type VideoQuestion,
} from '@domain/video_answer'

function QuestionsEditor(props: {
  value: VideoQuestion[]
  onChange: (value: VideoQuestion[]) => void
  errors: Record<string, string>
}) {
  const { value, onChange, errors } = props
  const set = (index: number, patch: Partial<VideoQuestion>) =>
    onChange(value.map((question, i) => (i === index ? { ...question, ...patch } : question)))
  const moveUp = (index: number) => {
    const next = [...value]
    next.splice(index - 1, 0, ...next.splice(index, 1))
    onChange(next)
  }

  return (
    <div className="space-y-3">
      {value.map((question, index) => (
        <div key={index} className="space-y-3 rounded-md border border-slate-200 p-3">
          <Field
            label={`Question ${index + 1}`}
            name={`questions.${index}.prompt`}
            error={errors[`questions.${index}.prompt`]}
          >
            <TextInput
              name={`questions.${index}.prompt`}
              maxLength={VIDEO_QUESTION_MAX}
              value={question.prompt}
              onChange={(e) => set(index, { prompt: e.target.value })}
              required
            />
          </Field>
          <Field
            label="Planned length"
            hint="Everybody may take up to double, so a longer video says nothing about an applicant."
            name={`questions.${index}.seconds`}
            error={errors[`questions.${index}.seconds`]}
          >
            <Select
              name={`questions.${index}.seconds`}
              value={question.seconds}
              onChange={(e) => set(index, { seconds: Number(e.target.value) })}
            >
              {VIDEO_SECONDS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} seconds
                </option>
              ))}
            </Select>
          </Field>
          <div className="space-x-3 text-right">
            {index > 0 ? (
              <Button
                type="button"
                variant="link"
                aria-label={`Move question ${index + 1} up`}
                onClick={() => moveUp(index)}
              >
                Up
              </Button>
            ) : null}
            {value.length > VIDEO_QUESTIONS.min ? (
              <Button
                type="button"
                variant="link"
                aria-label={`Remove question ${index + 1}`}
                onClick={() => onChange(value.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            ) : null}
          </div>
        </div>
      ))}
      {errors.questions ? <p className="text-sm text-red-700">{errors.questions}</p> : null}
      {value.length < VIDEO_QUESTIONS.max ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => onChange([...value, { prompt: '', seconds: VIDEO_SECONDS_DEFAULT }])}
        >
          Add a question
        </Button>
      ) : null}
    </div>
  )
}

type Props = {
  job: { id: number; title: string }
  saved: boolean
  introduction: string | null
  questions: VideoQuestion[]
}

export default function VideoQuestionsPage({ job, saved, introduction, questions }: Props) {
  const form = useForm({ introduction: introduction ?? '', questions })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(`/employer/jobs/${job.id}/video-questions`, { preserveScroll: true })
  }

  return (
    <AppLayout title={`Video questions: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Video questions</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        {VIDEO_QUESTIONS.min} or {VIDEO_QUESTIONS.max} questions for applicants you want to know
        more about. You ask them one by one, on their application; nobody is asked automatically
        when they apply. They have {VIDEO_INVITATION_DAYS} days, and choose for each question
        whether they answer on video or in writing. No program looks at the videos: you do.
      </p>

      <form onSubmit={submit} className="space-y-6">
        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Questions</h2>
          <p className="mb-4 text-xs text-slate-500">
            Applicants see all of them before they answer. Ask about the work. Leave out age,
            family, health, origin, religion and the like. A video shows some of that anyway, so use
            this only where it matters how somebody speaks to people.
          </p>
          <QuestionsEditor
            value={form.data.questions}
            onChange={(value) => form.setData('questions', value)}
            errors={errors}
          />
        </Card>
        <Card>
          <Field
            label="A few words to the applicant"
            name="introduction"
            error={errors.introduction}
            hint="Optional. Shown above the questions."
          >
            <TextArea
              name="introduction"
              rows={4}
              maxLength={2000}
              value={form.data.introduction}
              onChange={(e) => form.setData('introduction', e.target.value)}
            />
          </Field>
        </Card>
        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={form.processing}>Save</Button>
          <span className="text-sm text-slate-500">
            {saved
              ? 'Applicants who were asked already keep the questions they got.'
              : 'Once this is saved, you can ask applicants on their application.'}{' '}
            Videos are deleted {VIDEO_KEEP_DAYS} days after they were sent.
          </span>
        </div>
      </form>
    </AppLayout>
  )
}
