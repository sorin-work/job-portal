import { Link, router, useForm } from '@inertiajs/react'
import { useEffect, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { useMay } from '~/lib/use_may'
import {
  Said,
  TopicHelp,
  formsText,
  type FormCorrection,
  type FormsStanding,
} from '~/components/interview_forms'
import { Alert, Button, Card, Field, Select, TextArea } from '~/components/ui'
import { forgetDraft, useDraft, type StoredDraft } from '~/lib/use_draft'
import {
  CORRECTIONS_MAX,
  CORRECTION_REASON_MAX,
  FORM_BLOCKS,
  FORM_TEXT_MAX,
  LEVELS,
  LEVEL_KEYS,
  RECOMMENDATIONS,
  RECOMMENDATION_KEYS,
  sendProblem,
  wordsFor,
  type FormAnswer,
  type FormContent,
  type KitTopic,
} from '@domain/interview_kit'

type OwnForm = StoredDraft & {
  id: number
  topics: KitTopic[]
  begunAt: string
  sentAt: string | null
  kitChanged: boolean
  corrections: FormCorrection[]
}

type Props = {
  application: { id: number; name: string; job: { id: number; title: string } }
  standing: FormsStanding
  scoresExist: boolean
  kit: KitTopic[] | null
  form: OwnForm | null
}

const url = (application: Props['application']) => `/employer/applications/${application.id}`

function Choices<Key extends string>(props: {
  legend: string
  name: string
  words: Record<Key, string>
  keys: Key[]
  value: Key | null
  onChange: (value: Key) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-slate-700">{props.legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {props.keys.map((key) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={props.name}
              value={key}
              checked={props.value === key}
              onChange={() => props.onChange(key)}
            />
            {props.words[key]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** What became of the last key, in words, and what the page does about it. */
function SaveLine({ draft }: { draft: ReturnType<typeof useDraft> }) {
  const { state, savedAt, problem } = draft
  if (state === 'offline') {
    return (
      <Alert kind="error">
        Not saved on the server right now, probably because of the connection. You can go on
        writing: every word is kept in this browser, and the page tries again by itself. Leave it
        open until it says that everything is saved.
      </Alert>
    )
  }
  if (state === 'signed_out') {
    return (
      <Alert kind="error">
        You are signed out, so nothing is saved on the server. Your text is kept in this browser.{' '}
        <a href="/login" target="_blank" rel="noreferrer" className="underline">
          Sign in on another tab
        </a>
        , and this page saves it by itself.
      </Alert>
    )
  }
  if (state === 'over') {
    return (
      <Alert kind="error">
        {problem} What is on this page is not saved any more.{' '}
        <button type="button" className="underline" onClick={() => router.reload()}>
          Load the page again
        </button>
      </Alert>
    )
  }
  if (state === 'changed') {
    return (
      <Alert kind="error">
        Nothing is saved right now: this form was changed on another page as well. Choose at the top
        which version stays.
      </Alert>
    )
  }
  return (
    <p className="text-sm text-slate-600">
      {state === 'waiting'
        ? 'Saving…'
        : savedAt
          ? `Everything is saved, ${savedAt.toLocaleTimeString()}.`
          : 'Everything is saved.'}
    </p>
  )
}

/** Two pages have changed the same draft: nobody but the writer knows which is right. */
function TwoVersions(props: { draft: ReturnType<typeof useDraft>; topics: KitTopic[] }) {
  const { draft, topics } = props
  const { other, content, choose } = draft
  if (!other) return null
  const differs = (a: FormAnswer, b: FormAnswer) => a.level !== b.level || a.note !== b.note
  const changed = topics.flatMap((topic, index) => {
    const theirs = other.content.answers[index]
    return differs(theirs, content.answers[index]) ? [{ title: topic.title, ...theirs }] : []
  })
  const endDiffers =
    other.content.recommendation !== content.recommendation ||
    other.content.reason !== content.reason
  return (
    <Card>
      <div role="alert">
        <h2 className="mb-1 font-semibold">This form was changed on another page as well</h2>
        <p className="text-sm text-slate-700">
          Below is what this browser has. The server has another version, and only one can stay.
          Nothing is saved until you choose. Where the other version differs, it says:
        </p>
      </div>
      <dl className="my-3 space-y-2 text-sm">
        {changed.map((answer) => (
          <div key={answer.title}>
            <dt className="font-medium text-slate-700">{answer.title}</dt>
            <dd className="break-words whitespace-pre-line text-slate-800">
              {[answer.level && LEVELS[answer.level], answer.note].filter(Boolean).join('\n') ||
                'Nothing'}
            </dd>
          </div>
        ))}
        {endDiffers ? (
          <div>
            <dt className="font-medium text-slate-700">What you recommend</dt>
            <dd className="break-words whitespace-pre-line text-slate-800">
              {[
                other.content.recommendation && RECOMMENDATIONS[other.content.recommendation],
                other.content.reason,
              ]
                .filter(Boolean)
                .join('\n') || 'Nothing'}
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={() => choose('mine')}>
          Keep what is on this page
        </Button>
        <Button type="button" variant="secondary" onClick={() => choose('other')}>
          Take the other version
        </Button>
      </div>
    </Card>
  )
}

function DraftForm({ application, form }: { application: Props['application']; form: OwnForm }) {
  const readsOthers = useMay()('applicants.whole')
  const draft = useDraft(`${url(application)}/form`, form.id, form)
  const { content, change } = draft
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const answer = (index: number, patch: Partial<FormAnswer>) =>
    change({
      ...content,
      answers: content.answers.map((old, i) => (i === index ? { ...old, ...patch } : old)),
    })
  const end = (patch: Partial<FormContent>) => change({ ...content, ...patch })

  async function submit(event: FormEvent) {
    event.preventDefault()
    const missing = sendProblem(form.topics, content)
    setProblem(missing)
    if (missing) return
    const readers = readsOthers
      ? 'The others who sent theirs can read it then, and you can read theirs.'
      : 'Your colleagues who decide about the applicant can read it then.'
    const final = 'It cannot be changed afterwards, only corrected next to it.'
    if (!confirm(`Send your form? ${readers} ${final}`)) return
    setSending(true)
    const failed = await draft.send()
    if (failed === null) return router.visit(`${url(application)}/form${readsOthers ? 's' : ''}`)
    setProblem(failed)
    setSending(false)
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <TwoVersions draft={draft} topics={form.topics} />
      {draft.putBack ? (
        <Alert kind="info">
          This browser still had text that was not saved when the page was closed. It is back in the
          form.
        </Alert>
      ) : null}
      {form.kitChanged ? (
        <Alert kind="info">
          The kit was changed after you began. Your form keeps the topics from then.
        </Alert>
      ) : null}
      {form.topics.map((topic, index) => (
        <Card key={index}>
          <h2 className="mb-2 font-semibold">
            {index + 1}. {topic.title}
          </h2>
          <TopicHelp topic={topic} />
          <Choices
            legend="What you heard"
            name={`level-${index}`}
            words={LEVELS}
            keys={LEVEL_KEYS}
            value={content.answers[index].level}
            onChange={(level) => answer(index, { level })}
          />
          <div className="mt-3">
            <Field label="Note" name={`note-${index}`}>
              <TextArea
                name={`note-${index}`}
                rows={4}
                maxLength={FORM_TEXT_MAX}
                placeholder="What they said, as closely as you can"
                value={content.answers[index].note}
                onChange={(e) => answer(index, { note: e.target.value })}
              />
            </Field>
          </div>
        </Card>
      ))}
      <Card>
        <h2 className="mb-3 font-semibold">In the end</h2>
        <Choices
          legend="What you recommend"
          name="recommendation"
          words={RECOMMENDATIONS}
          keys={RECOMMENDATION_KEYS}
          value={content.recommendation}
          onChange={(recommendation) => end({ recommendation })}
        />
        <div className="mt-3">
          <Field
            label="Why"
            name="reason"
            hint="It moves nobody: that stays a click of its own on the application."
          >
            <TextArea
              name="reason"
              rows={4}
              maxLength={FORM_TEXT_MAX}
              value={content.reason}
              onChange={(e) => end({ reason: e.target.value })}
            />
          </Field>
        </div>
      </Card>
      <div className="sticky bottom-0 space-y-3 border-t border-slate-200 bg-slate-50 py-3">
        <div role="status">
          <SaveLine draft={draft} />
        </div>
        {problem ? <Alert kind="error">{problem}</Alert> : null}
        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={sending || draft.state === 'changed' || draft.state === 'over'}>
            {sending ? 'Sending…' : 'Send my form'}
          </Button>
          <Button
            type="button"
            variant="link"
            disabled={sending}
            onClick={() => {
              if (!confirm('Delete your draft with everything in it?')) return
              draft.discard()
              router.delete(`${url(application)}/form`)
            }}
          >
            Delete the draft
          </Button>
        </div>
      </div>
    </form>
  )
}

function CorrectionForm({
  application,
  form,
}: {
  application: Props['application']
  form: OwnForm
}) {
  const correction = useForm({ about: 'recommendation', value: '', reason: '' })
  const { data, errors } = correction
  const topic = data.about === 'recommendation' ? null : Number(data.about)
  const keys = topic === null ? RECOMMENDATION_KEYS : LEVEL_KEYS

  function submit(event: FormEvent) {
    event.preventDefault()
    correction.transform(({ value, reason }) => ({ topic, value, reason }) as never)
    correction.post(`${url(application)}/form/corrections`, {
      preserveScroll: true,
      onSuccess: (page) => {
        if (!(page.props as { flash?: { error: string | null } }).flash?.error) correction.reset()
      },
    })
  }

  return (
    <Card>
      <h2 className="mb-1 font-semibold">Correct something</h2>
      <p className="mb-4 text-sm text-slate-600">
        What you sent stays as it is. A correction stands next to it with its date, because you
        could read the other forms by then.
      </p>
      <form onSubmit={submit} className="space-y-4">
        <Field label="What about" name="about">
          <Select
            name="about"
            value={data.about}
            onChange={(e) => correction.setData({ ...data, about: e.target.value, value: '' })}
          >
            <option value="recommendation">What you recommend</option>
            {form.topics.map(({ title }, index) => (
              <option key={index} value={index}>
                {title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="What it should say" name="value" error={errors.value}>
          <Select
            name="value"
            value={data.value}
            onChange={(e) => correction.setData('value', e.target.value)}
          >
            <option value="">Choose</option>
            {keys.map((key) => (
              <option key={key} value={key}>
                {wordsFor(topic, key)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Why" name="correction-reason" error={errors.reason}>
          <TextArea
            name="correction-reason"
            rows={3}
            maxLength={CORRECTION_REASON_MAX}
            value={data.reason}
            onChange={(e) => correction.setData('reason', e.target.value)}
          />
        </Field>
        <Button
          variant="secondary"
          disabled={correction.processing || !data.value || !data.reason.trim()}
        >
          Add the correction
        </Button>
      </form>
    </Card>
  )
}

function SentForm({ application, form }: { application: Props['application']; form: OwnForm }) {
  // Another tab may have left something behind.
  useEffect(() => forgetDraft(form.id), [form.id])
  const readsOthers = useMay()('applicants.whole')
  const { content, corrections } = form
  return (
    <div className="space-y-6">
      <Alert kind="info">
        You sent this form on {new Date(form.sentAt!).toLocaleString()}.{' '}
        {readsOthers ? (
          <Link href={`${url(application)}/forms`} className="font-medium underline">
            Read all forms side by side
          </Link>
        ) : null}
      </Alert>
      <Card className="space-y-5">
        {form.topics.map((topic, index) => (
          <section key={index}>
            <h2 className="text-sm text-slate-500">{topic.title}</h2>
            <Said
              words={LEVELS[content.answers[index].level!]}
              note={content.answers[index].note}
              corrections={corrections.filter((row) => row.topic === index)}
            />
          </section>
        ))}
        <section className="border-t border-slate-200 pt-4">
          <h2 className="text-sm text-slate-500">What you recommend</h2>
          <Said
            words={RECOMMENDATIONS[content.recommendation!]}
            note={content.reason}
            corrections={corrections.filter((row) => row.topic === null)}
          />
        </section>
      </Card>
      {corrections.length < CORRECTIONS_MAX ? (
        <CorrectionForm application={application} form={form} />
      ) : null}
    </div>
  )
}

/** Before the form: what to ask, and the button that begins it. */
function Preparation({ application, standing, kit }: Props) {
  const may = useMay()
  const [busy, setBusy] = useState(false)
  const options = { onStart: () => setBusy(true), onFinish: () => setBusy(false) }
  if (standing.block) {
    return (
      <Alert kind="info">
        {FORM_BLOCKS[standing.block]}{' '}
        {standing.block === 'no_kit' && may('adverts.edit') ? (
          <Link
            href={`/employer/jobs/${application.job.id}/interview-kit`}
            className="font-medium underline"
          >
            Write down what to ask
          </Link>
        ) : null}
        {standing.block === 'reads' ? (
          <Link href={`${url(application)}/forms`} className="font-medium underline">
            Read them side by side
          </Link>
        ) : null}
      </Alert>
    )
  }
  return (
    <Card>
      <h2 className="mb-1 font-semibold">What to talk about</h2>
      <p className="mb-4 text-sm text-slate-600">
        Begin the form before or during the talk. It is saved while you write, and until you send it
        nobody else can see it or that you began.
      </p>
      <ol className="mb-5 space-y-4">
        {kit!.map((topic, index) => (
          <li key={index}>
            <h3 className="mb-1 text-sm font-semibold">
              {index + 1}. {topic.title}
            </h3>
            <TopicHelp topic={topic} />
          </li>
        ))}
      </ol>
      <Button
        type="button"
        disabled={busy}
        onClick={() => router.post(`${url(application)}/form`, {}, options)}
      >
        Begin my form
      </Button>
    </Card>
  )
}

/** For those who take no part in the interviews. */
function ReadOnly({ application, standing }: Pick<Props, 'application' | 'standing'>) {
  const may = useMay()
  if (!may('applicants.whole') || standing.mayRead || standing.block === 'erased') return null
  return (
    <Card>
      <h2 className="mb-1 font-semibold">You do not talk to {application.name}?</h2>
      <p className="mb-3 text-sm text-slate-600">
        {formsText(standing.sent)} You can read the forms without writing one. From then on you
        cannot write one about this applicant, because it would no longer be your own view. Your
        team sees that you chose this.
      </p>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          const draft = standing.own === 'draft' ? ' Your draft is deleted.' : ''
          if (
            confirm(`Read the forms and give up writing one about ${application.name}?${draft}`)
          ) {
            router.post(`${url(application)}/forms/reading`)
          }
        }}
      >
        Read without writing one
      </Button>
    </Card>
  )
}

export default function InterviewFormPage(props: Props) {
  const { application, standing, scoresExist, form } = props
  const sent = !!form?.sentAt
  return (
    <AppLayout title={`Your form about ${application.name}`}>
      <Link href={url(application)} className="text-sm text-brand-700 hover:underline">
        {application.name}, {application.job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Your form about {application.name}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        {sent ? null : 'Write down what you heard before you read or hear what the others think. '}
        {application.name} does not see the forms here, but can ask your company for what is written
        in them.
      </p>
      <div className="max-w-3xl space-y-6">
        {!sent && !standing.mayRead && scoresExist ? (
          <Alert kind="info">
            An AI model has suggested scores for the written interview. If you have not seen them
            yet, write your form first: a number that you know pulls your own view towards it.
          </Alert>
        ) : null}
        {!form ? (
          <Preparation {...props} />
        ) : sent ? (
          <SentForm application={application} form={form} />
        ) : (
          <DraftForm key={form.id} application={application} form={form} />
        )}
        <ReadOnly application={application} standing={standing} />
      </div>
    </AppLayout>
  )
}
