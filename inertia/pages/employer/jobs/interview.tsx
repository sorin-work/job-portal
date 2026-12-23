import { Link, useForm } from '@inertiajs/react'
import type { FormEvent, ReactNode } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import {
  FOLLOW_UPS_PER_TOPIC,
  INTERVIEW_MINUTES,
  INTERVIEW_QUESTIONS,
  INTERVIEW_TOPICS,
  type InterviewGuideCopy,
} from '@domain/interview'

type Topic = { title: string; lookFor: string }

/**
 * Also on the admins' page of a general interview, and for the kits of people,
 * whose topics have more to them: `blank` is a new one and `more` its fields.
 */
export function TopicsEditor<T extends Topic = Topic>(props: {
  value: T[]
  onChange: (value: T[]) => void
  errors: Record<string, string>
  min?: number
  blank?: T
  more?: (topic: T, index: number, change: (patch: Partial<T>) => void) => ReactNode
}) {
  const { value, onChange, errors, min = INTERVIEW_TOPICS.min } = props
  const blank = props.blank ?? ({ title: '', lookFor: '' } as T)
  const set = (index: number, patch: Partial<T>) =>
    onChange(value.map((topic, i) => (i === index ? { ...topic, ...patch } : topic)))
  const move = (index: number, by: number) => {
    const next = [...value]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    onChange(next)
  }

  return (
    <div className="space-y-3">
      {value.map((topic, index) => (
        <div key={index} className="space-y-3 rounded-md border border-slate-200 p-3">
          <Field
            label={`Topic ${index + 1}`}
            name={`topics.${index}.title`}
            error={errors[`topics.${index}.title`]}
          >
            <TextInput
              name={`topics.${index}.title`}
              maxLength={160}
              value={topic.title}
              onChange={(e) => set(index, { title: e.target.value } as Partial<T>)}
            />
          </Field>
          <Field
            label="What a good answer shows"
            name={`topics.${index}.lookFor`}
            error={errors[`topics.${index}.lookFor`]}
          >
            <TextInput
              name={`topics.${index}.lookFor`}
              maxLength={500}
              value={topic.lookFor}
              onChange={(e) => set(index, { lookFor: e.target.value } as Partial<T>)}
            />
          </Field>
          {props.more?.(topic, index, (patch) => set(index, patch))}
          <div className="space-x-3 text-right">
            {index > 0 ? (
              <Button
                type="button"
                variant="link"
                aria-label={`Move topic ${index + 1} up`}
                onClick={() => move(index, -1)}
              >
                Up
              </Button>
            ) : null}
            {index < value.length - 1 ? (
              <Button
                type="button"
                variant="link"
                aria-label={`Move topic ${index + 1} down`}
                onClick={() => move(index, 1)}
              >
                Down
              </Button>
            ) : null}
            {value.length > min ? (
              <Button
                type="button"
                variant="link"
                aria-label={`Remove topic ${index + 1}`}
                onClick={() => onChange(value.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            ) : null}
          </div>
        </div>
      ))}
      {errors.topics ? <p className="text-sm text-red-700">{errors.topics}</p> : null}
      {value.length < INTERVIEW_TOPICS.max ? (
        <Button type="button" variant="secondary" onClick={() => onChange([...value, blank])}>
          Add a topic
        </Button>
      ) : null}
    </div>
  )
}

type Props = {
  job: { id: number; title: string }
  saved: boolean
  available: boolean
  /** The company's AI budget for this month is used up. */
  paused: boolean
  guide: InterviewGuideCopy & { enabled: boolean; inviteEveryone: boolean }
}

export default function InterviewGuidePage({ job, saved, available, paused, guide }: Props) {
  const form = useForm({
    enabled: guide.enabled,
    inviteEveryone: guide.inviteEveryone,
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
      minutes: Number(data.minutes),
      maxQuestions: Number(data.maxQuestions),
    }))
    form.put(`/employer/jobs/${job.id}/interview`, {
      preserveScroll: true,
      onSuccess: () => form.setDefaults(),
    })
  }

  return (
    <AppLayout title={`Interview: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Written interview</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        An AI model asks applicants about your topics, one question at a time, and follows up when
        an answer is vague. You read the answers. Afterwards a model suggests a score for each
        topic, with quotes, which you can correct. Neither of them moves or rejects anyone.
      </p>

      {available ? null : (
        <div className="mb-6">
          <Alert kind="info">
            No AI model is set up on this site, so nobody can be invited or interviewed right now.
          </Alert>
        </div>
      )}

      {paused ? (
        <div className="mb-6">
          <Alert kind="info">
            Your company's AI budget for this month is used up. Running interviews go on. People you
            invite can start next month, or once there is more budget.
          </Alert>
        </div>
      ) : null}

      <form onSubmit={submit} className="space-y-6">
        <Card className="space-y-3 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.data.enabled}
              onChange={(e) => form.setData('enabled', e.target.checked)}
            />
            <span>
              <span className="font-medium">Interviews are on</span>
              <span className="block text-slate-500">
                Off stops new invitations and those not started yet. A running interview goes on.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.data.inviteEveryone}
              onChange={(e) => form.setData('inviteEveryone', e.target.checked)}
            />
            <span>
              <span className="font-medium">Invite everyone who applies</span>
              <span className="block text-slate-500">
                Right after they apply. Those who applied before are invited one by one, on their
                application.
              </span>
            </span>
          </label>
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Topics</h2>
          <p className="mb-4 text-xs text-slate-500">
            {INTERVIEW_TOPICS.min} to {INTERVIEW_TOPICS.max}, asked in this order. Candidates see
            them before they start, and the interview is held in the language they are written in.
            What a good answer shows is for your team and for the suggested scores: neither the
            candidate nor the AI model that asks gets it. Leave out age, family, health, origin,
            religion and the like; the model is told never to ask about them.
          </p>
          <TopicsEditor
            value={form.data.topics}
            onChange={(topics) => form.setData('topics', topics)}
            errors={errors}
          />
        </Card>

        <Card className="grid gap-4 md:grid-cols-2">
          <Field
            label="Time limit (minutes)"
            name="minutes"
            error={errors.minutes}
            hint="Only the time in which a question waits for an answer counts."
          >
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
          <Field
            label="Questions at most"
            name="maxQuestions"
            error={errors.maxQuestions}
            hint={`Every topic gets one, and up to ${FOLLOW_UPS_PER_TOPIC} follow-ups if there is room.`}
          >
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
              hint="Optional. Shown before they start, above the explanation of how it works."
            >
              <TextArea
                name="introduction"
                rows={4}
                maxLength={2000}
                value={form.data.introduction}
                onChange={(e) => form.setData('introduction', e.target.value)}
              />
            </Field>
          </div>
        </Card>

        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={form.processing}>Save</Button>
          {saved && available && !paused ? (
            form.isDirty ? (
              <span className="text-sm text-slate-500">Save first to try it out.</span>
            ) : (
              <Link
                href={`/employer/jobs/${job.id}/interview/trial`}
                className="text-sm font-medium text-brand-700 underline"
              >
                Try it as a candidate
              </Link>
            )
          ) : null}
        </div>
      </form>
    </AppLayout>
  )
}
