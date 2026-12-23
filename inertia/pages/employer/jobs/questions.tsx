import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea } from '~/components/ui'
import type { PageProps } from '~/types'
import { QUESTION_LIMITS } from '@domain/advert_questions'

type Published = { id: number; question: string; answer: string }

type Props = {
  job: { id: number; title: string; path: string; status: string; open: boolean; hidden: boolean }
  machine: { on: boolean; available: boolean }
  open: Array<{ id: number; question: string; on: string }>
  answered: Array<{
    id: number
    question: string
    answer: string
    on: string
    by: string
    published: boolean
  }>
  setAside: number
  ended: number
  published: Published[]
}

/** A day of the server, whatever the zone of the browser. */
const day = (value: string) => new Date(value).toLocaleDateString(undefined, { timeZone: 'UTC' })

const many = (count: number) => `${count} ${count === 1 ? 'question' : 'questions'}`

export default function AdvertQuestionsPage(props: Props) {
  const { job, open, answered, published } = props
  const waits = job.hidden || !job.open
  return (
    <AppLayout title={`Questions: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Questions about this advert</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        You do not see who asks, because people ask more openly that way. If they apply later, that
        does not show either.
      </p>

      <div className="space-y-8">
        {job.hidden ? (
          <Alert kind="info">
            This advert is hidden. Nobody can ask, and questions can be answered once it is shown
            again.
          </Alert>
        ) : !job.open ? (
          <Alert kind="info">
            {job.status === 'draft'
              ? 'People can ask once the advert is published.'
              : 'This advert is closed, so nobody can ask. Answers on it stay on its page.'}
          </Alert>
        ) : null}

        <Machine jobId={job.id} machine={props.machine} />

        <section>
          <h2 className="mb-3 text-lg font-semibold">Open ({open.length})</h2>
          {open.length ? (
            <ul className="space-y-4">
              {open.map((question) => (
                <li key={question.id}>
                  <OpenQuestion jobId={job.id} question={question} waits={waits} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">No question waits for you.</p>
          )}
        </section>

        <section>
          <h2 className="mb-1 text-lg font-semibold">On the advert ({published.length})</h2>
          <p className="mb-3 text-sm text-slate-600">
            Everybody can read these on the page of the advert. Look at them again when you change
            its text.
          </p>
          {published.length ? (
            <ul className="space-y-4">
              {published.map((item) => (
                <li key={`${item.id} ${item.question} ${item.answer}`}>
                  <PublishedAnswer jobId={job.id} item={item} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">Nothing yet.</p>
          )}
        </section>

        {answered.length || props.setAside || props.ended ? (
          <section>
            <h2 className="mb-3 text-lg font-semibold">Answered ({answered.length})</h2>
            <ul className="space-y-4">
              {answered.map((item) => (
                <li key={item.id}>
                  <Card className="space-y-1 text-sm">
                    <p className="font-medium break-words whitespace-pre-line">{item.question}</p>
                    <p className="break-words whitespace-pre-line text-slate-700">{item.answer}</p>
                    <p className="text-xs text-slate-500">
                      {item.by}, {day(item.on)}
                      {item.published ? ' · on the advert' : ' · only to whoever asked'}
                    </p>
                  </Card>
                </li>
              ))}
            </ul>
            {props.setAside ? (
              <p className="mt-3 text-sm text-slate-600">{many(props.setAside)} set aside.</p>
            ) : null}
            {props.ended ? (
              <p className="mt-3 text-sm text-slate-600">
                {many(props.ended)} ended without an answer when the advert closed.
              </p>
            ) : null}
          </section>
        ) : null}
      </div>
    </AppLayout>
  )
}

function Machine({ jobId, machine }: { jobId: number; machine: Props['machine'] }) {
  if (!machine.available) return null
  return (
    <Card className="flex flex-wrap items-start justify-between gap-3">
      <div className="max-w-xl text-sm">
        <h2 className="font-semibold">Answers by AI: {machine.on ? 'on' : 'off'}</h2>
        <p className="mt-1 text-slate-600">
          {machine.on
            ? 'An AI model answers visitors first, only from the advert and your company page, and always with the sentence it comes from. What they do not say comes to you. It counts towards the AI usage of your company, with a limit per day.'
            : 'No AI model answers. Every question comes to you.'}
        </p>
      </div>
      <Button
        type="button"
        variant="secondary"
        onClick={() =>
          router.put(
            `/employer/jobs/${jobId}/questions/ai`,
            { on: !machine.on },
            { preserveScroll: true }
          )
        }
      >
        {machine.on ? 'Switch off' : 'Switch on'}
      </Button>
    </Card>
  )
}

function OpenQuestion(props: { jobId: number; question: Props['open'][number]; waits: boolean }) {
  const { jobId, question, waits } = props
  const path = `/employer/jobs/${jobId}/questions/${question.id}`
  const form = useForm({ answer: '', publish: false, question: question.question })
  const { answer, question: asked } = QUESTION_LIMITS

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`${path}/answer`, { preserveScroll: true, preserveState: keepAfterError })
  }

  return (
    <Card className="space-y-4">
      <div>
        <p className="font-medium break-words whitespace-pre-line">{question.question}</p>
        <p className="text-xs text-slate-500">Asked on {day(question.on)}</p>
      </div>
      {waits ? null : (
        <form onSubmit={submit} className="space-y-4">
          <Field
            label="Your answer"
            name={`answer-${question.id}`}
            error={form.errors.answer}
            hint="Whoever asked gets it by email, from your company and without your name."
          >
            <TextArea
              name={`answer-${question.id}`}
              rows={3}
              required
              maxLength={answer.max}
              value={form.data.answer}
              onChange={(event) => form.setData('answer', event.target.value)}
            />
          </Field>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.data.publish}
              onChange={(event) => form.setData('publish', event.target.checked)}
            />
            <span>Put the question and this answer on the advert for everybody</span>
          </label>
          {form.data.publish ? (
            <Field
              label="The question on the advert"
              name={`question-${question.id}`}
              error={form.errors.question}
              hint="Write it in your words, without anything that says who asked."
            >
              <TextArea
                name={`question-${question.id}`}
                rows={2}
                required
                maxLength={asked.max}
                value={form.data.question}
                onChange={(event) => form.setData('question', event.target.value)}
              />
            </Field>
          ) : null}
          <div className="flex flex-wrap items-center gap-4">
            <Button disabled={form.processing}>Send the answer</Button>
            <Button
              type="button"
              variant="link"
              disabled={form.processing}
              onClick={() => {
                if (
                  !confirm('Set this question aside? Whoever asked sees that you will not answer.')
                )
                  return
                router.post(`${path}/set-aside`, {}, { preserveScroll: true })
              }}
            >
              Set aside without an answer
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}

/** What was typed stays when it was refused, with or without a field to blame. */
const keepAfterError = (page: { props: unknown }) => {
  const { flash, errors } = page.props as PageProps
  return flash.error !== null || Object.keys(errors ?? {}).length > 0
}

function PublishedAnswer({ jobId, item }: { jobId: number; item: Published }) {
  const [editing, setEditing] = useState(false)
  const form = useForm({ question: item.question, answer: item.answer })
  const path = `/employer/jobs/${jobId}/answers/${item.id}`

  if (!editing) {
    return (
      <Card className="text-sm">
        <p className="font-medium break-words">{item.question}</p>
        <p className="mt-1 break-words whitespace-pre-line text-slate-700">{item.answer}</p>
        <div className="mt-2 -ml-4 flex">
          <Button
            type="button"
            variant="link"
            aria-label={`Change: ${item.question}`}
            onClick={() => setEditing(true)}
          >
            Change
          </Button>
          <Button
            type="button"
            variant="link"
            aria-label={`Take off the advert: ${item.question}`}
            onClick={() => {
              if (confirm('Take this question and its answer off the advert?')) {
                router.delete(path, { preserveScroll: true })
              }
            }}
          >
            Take off the advert
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          form.put(path, { preserveScroll: true, onSuccess: () => setEditing(false) })
        }}
      >
        <Field label="Question" name={`published-${item.id}`} error={form.errors.question}>
          <TextArea
            name={`published-${item.id}`}
            rows={2}
            required
            maxLength={QUESTION_LIMITS.question.max}
            value={form.data.question}
            onChange={(event) => form.setData('question', event.target.value)}
          />
        </Field>
        <Field label="Answer" name={`published-answer-${item.id}`} error={form.errors.answer}>
          <TextArea
            name={`published-answer-${item.id}`}
            rows={3}
            required
            maxLength={QUESTION_LIMITS.answer.max}
            value={form.data.answer}
            onChange={(event) => form.setData('answer', event.target.value)}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={form.processing}>Save</Button>
          <Button
            type="button"
            variant="link"
            onClick={() => {
              form.reset()
              setEditing(false)
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  )
}
