import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextArea } from '~/components/ui'
import { TopicsEditor } from '~/pages/employer/jobs/interview'
import {
  KIT_QUESTIONS_MAX,
  KIT_QUESTION_MAX,
  KIT_TOPICS,
  readQuestions,
  type KitTopic,
} from '@domain/interview_kit'

/** The questions are one text while they are edited, one per line. */
type Topic = { title: string; lookFor: string; questions: string }

const editable = (topics: KitTopic[]): Topic[] =>
  topics.map(({ title, lookFor, questions }) => ({
    title,
    lookFor: lookFor ?? '',
    questions: questions.join('\n'),
  }))

type Props = {
  job: { id: number; title: string }
  saved: boolean
  topics: KitTopic[]
  /** The topics of the written interview, when this advert has one. */
  guide: KitTopic[] | null
}

export default function InterviewKitPage({ job, saved, topics, guide }: Props) {
  const form = useForm({ topics: editable(topics) })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      topics: data.topics.map((topic) => ({
        ...topic,
        questions: readQuestions(topic.questions),
      })) as unknown as Topic[],
    }))
    form.put(`/employer/jobs/${job.id}/interview-kit`, {
      preserveScroll: true,
      onSuccess: () => form.setDefaults(),
    })
  }

  /** One line of the box is wrong; the box shows it. */
  const questionsError = (index: number) =>
    Object.entries(errors).find(([name]) => name.startsWith(`topics.${index}.questions`))?.[1]

  return (
    <AppLayout title={`Interview kit: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Interview kit</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        What people of your team ask about when they talk to applicants. Everybody fills in a form
        of their own about these topics, and reads those of the others after sending it. Applicants
        see neither the kit nor the forms here.
      </p>

      <form onSubmit={submit} className="space-y-6">
        {guide ? (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-700">
              This advert has a written interview. With the same topics you can compare its
              suggested scores with what people say.
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (
                  !confirm(
                    'Replace the topics below with those of the written interview? Nothing is saved yet.'
                  )
                ) {
                  return
                }
                form.setData('topics', editable(guide))
              }}
            >
              Start from its topics
            </Button>
          </Card>
        ) : null}

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Topics</h2>
          <p className="mb-4 text-xs text-slate-500">
            Up to {KIT_TOPICS.max}. Ask every applicant about the same ones, or the forms say more
            about the questions than about the people. Leave out age, family, health, origin,
            religion and the like.
          </p>
          <TopicsEditor<Topic>
            value={form.data.topics}
            onChange={(value) => form.setData('topics', value)}
            errors={errors}
            min={KIT_TOPICS.min}
            blank={{ title: '', lookFor: '', questions: '' }}
            more={(topic, index, change) => (
              <Field
                label="Questions"
                name={`topics.${index}.questions`}
                error={questionsError(index)}
                hint={`Optional, one per line. Up to ${KIT_QUESTIONS_MAX}, with ${KIT_QUESTION_MAX} characters each.`}
              >
                <TextArea
                  name={`topics.${index}.questions`}
                  rows={3}
                  value={topic.questions}
                  onChange={(e) => change({ questions: e.target.value })}
                />
              </Field>
            )}
          />
        </Card>

        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={form.processing}>Save</Button>
          {saved ? (
            <span className="text-sm text-slate-500">
              A form keeps the topics it was begun with, also after a change here.
            </span>
          ) : null}
        </div>
      </form>
    </AppLayout>
  )
}
