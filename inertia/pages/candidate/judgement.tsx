import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea } from '~/components/ui'
import {
  ANSWER_WITHIN_DAYS,
  LOOK_AGAIN_TEXT,
  type JudgedTopic,
  type LookAgainState,
} from '@domain/look_again'
import { companyWithClient } from '@domain/house'
import { INCLUDES_WHAT_WAS_WRITTEN } from '@domain/data_export'

type Props = {
  interviewId: number
  application: { id: number; open: boolean; withdrawn: boolean }
  job: { title: string; company: string; client: string | null; website: string | null }
  outdated: boolean
  topics: JudgedTopic[] | null
  askUntil: string | null
  request: {
    state: LookAgainState
    reason: string
    askedAt: string
    dueAt: string
    answer: { text: string; changed: boolean; at: string; byJudge: boolean } | null
  } | null
}

const time = (value: string) => new Date(value).toLocaleString()

const PERSON = {
  changed: 'A person at the company changed what the AI model suggested. This is their judgement.',
  confirmed: 'A person at the company looked at this and came to the same judgement.',
}

function Topic({ topic, place }: { topic: JudgedTopic; place: number }) {
  return (
    <section className="border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold text-slate-900">
        {place + 1}. {topic.title}
      </h3>
      <p className="mt-1 text-sm break-words text-slate-900">
        <span className="text-slate-500">Judged as: </span>
        {topic.words}
      </p>
      <p className="mt-1 text-sm text-slate-600">
        {topic.person
          ? PERSON[topic.person]
          : (topic.note ?? 'Suggested by an AI model. No person changed it.')}
      </p>
      {topic.person && topic.note ? (
        <p className="mt-1 text-sm text-slate-600">{topic.note}</p>
      ) : null}
      {topic.quotes.length ? (
        <>
          <p className="mt-3 text-xs text-slate-500">
            What the AI model relied on in your answers:
          </p>
          <ul className="mt-1 space-y-2">
            {topic.quotes.map((quote) => (
              <li key={quote}>
                <blockquote className="border-l-2 border-brand-600 pl-3 text-sm break-words text-slate-800">
                  “{quote}”
                </blockquote>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}

function Website({ job }: Pick<Props, 'job'>) {
  if (!job.website) return <>{job.company}</>
  return (
    <a href={job.website} rel="noreferrer nofollow" className="text-brand-700 underline">
      {job.company}
    </a>
  )
}

function Ask({ interviewId, job, askUntil }: Props) {
  const form = useForm({ reason: '' })
  function submit(event: FormEvent) {
    event.preventDefault()
    // Up to the request, which is first on the page once it is sent.
    form.post(`/interviews/${interviewId}/look-again`, { preserveScroll: 'errors' })
  }
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Ask a person to look again</h2>
      <div className="mb-4 space-y-2 text-sm text-slate-700">
        <p>
          Do you see it differently? Then a person at {job.company} is asked to read your reason and
          your answers and to write back within {ANSWER_WITHIN_DAYS} days. This site has no AI model
          write that answer.
        </p>
        <p>
          You can ask once for this interview, until {time(askUntil!)}. Asking does not change a
          decision about your application by itself.
        </p>
      </div>
      <form onSubmit={submit} className="space-y-3">
        <Field
          label="What should they look at?"
          name="reason"
          error={form.errors.reason}
          hint={`The team of ${job.company} reads this. No AI model gets it. You cannot change it after sending.`}
        >
          <TextArea
            name="reason"
            rows={6}
            required
            minLength={LOOK_AGAIN_TEXT.reason.min}
            maxLength={LOOK_AGAIN_TEXT.reason.max}
            aria-describedby={form.errors.reason ? 'reason-error' : undefined}
            value={form.data.reason}
            onChange={(event) => form.setData('reason', event.target.value)}
          />
        </Field>
        <Button disabled={form.processing || !form.data.reason.trim()}>Send the request</Button>
      </form>
    </Card>
  )
}

function Request({ request, job }: { request: NonNullable<Props['request']>; job: Props['job'] }) {
  const { state, answer } = request
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Your request to look again</h2>
      <p className="text-xs text-slate-500">Sent on {time(request.askedAt)}</p>
      <p className="mt-1 text-sm break-words whitespace-pre-line text-slate-800">
        {request.reason}
      </p>
      <div className="mt-4 border-t border-slate-200 pt-4 text-sm text-slate-800">
        {state === 'open' ? (
          <p>
            {job.company} has until {time(request.dueAt)} to answer. You get an email when it does.
          </p>
        ) : null}
        {state === 'late' ? (
          <div className="space-y-2">
            <p>
              {job.company} had until {time(request.dueAt)} to answer and has not done so. We remind
              it before that time and once after it, and it can still answer. If it does, you get an
              email.
            </p>
            <p>
              Nothing changes by itself: what was judged and decided stays as it is. You can write
              to <Website job={job} /> directly.
            </p>
          </div>
        ) : null}
        {state === 'ended' ? (
          <p>You withdrew your application, so the company is not asked for an answer any more.</p>
        ) : null}
        {answer ? (
          <>
            <h3 className="font-semibold">
              {answer.changed
                ? 'A person looked again and judges something differently now'
                : 'A person looked again and changed nothing'}
            </h3>
            <p className="mt-2 break-words whitespace-pre-line">{answer.text}</p>
            <p className="mt-2 text-xs text-slate-500">
              {job.company}, {time(answer.at)}.{' '}
              {answer.byJudge
                ? 'The person who answered had corrected a score of this interview or made the decision about your application before you asked.'
                : 'The person who answered had not corrected a score of this interview or made the decision about your application before you asked. More about their part in it we do not know.'}
            </p>
          </>
        ) : null}
      </div>
    </Card>
  )
}

/** How the interview was judged, once the candidate may know, and their request. */
export default function Judgement(props: Props) {
  const { application, job, topics, outdated, askUntil, request } = props
  return (
    <AppLayout title={`How your interview was judged: ${job.title}`}>
      <Link
        href={`/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        Your application
      </Link>
      <h1 className="text-2xl font-semibold">How your interview was judged</h1>
      <p className="mb-6 text-slate-600">
        {job.title}, {companyWithClient(job.company, job.client)}
      </p>

      <div className="space-y-6">
        {request ? <Request request={request} job={job} /> : null}

        <Card>
          <h2 className="mb-2 font-semibold">Topic by topic</h2>
          {topics ? (
            <>
              <div className="mb-4 space-y-2 text-sm text-slate-700">
                <p>
                  An AI model read your answers and suggested how well each topic was covered. The
                  team of {job.company} could correct that. A model can be wrong.{' '}
                  {application.open
                    ? 'Nothing is decided by this: your application is still open.'
                    : 'It moved your application nowhere by itself.'}
                </p>
              </div>
              {outdated ? (
                <div className="mb-4">
                  <Alert kind="info">
                    This is from before you continued the interview. What you wrote after that is
                    not judged here.
                  </Alert>
                </div>
              ) : null}
              <div className="space-y-4">
                {topics.map((topic, place) => (
                  <Topic key={place} topic={topic} place={place} />
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-700">
              There is nothing to read at the moment, because the interview went on after you asked.
            </p>
          )}
        </Card>

        {askUntil ? <Ask {...props} /> : null}
        {!askUntil && !request ? (
          <Card>
            <h2 className="mb-2 font-semibold">Ask a person to look again</h2>
            <p className="text-sm text-slate-700">
              {application.withdrawn
                ? 'You withdrew this application, so you cannot ask for that here any more.'
                : 'The time to ask for that is over.'}
            </p>
          </Card>
        ) : null}

        <Card>
          <h2 className="mb-2 font-semibold">What is not on this page</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>
              The AI model also suggested a number from 1 to 5 for each topic, with a short reason,
              and was told what the company hopes to read. If you want to know these, ask{' '}
              <Website job={job} />
              {askUntil ? ', or write it into your request' : ''}.
              {INCLUDES_WHAT_WAS_WRITTEN ? (
                <>
                  {' '}
                  The number and the reason are also in the file when you{' '}
                  <Link href="/account/export" className="text-brand-700 underline">
                    download your data
                  </Link>
                  .
                </>
              ) : null}
            </li>
            <li>
              Notes and ratings of the team, and who in the team did what. How your answers were
              written is under each answer on{' '}
              <Link href={`/interviews/${props.interviewId}`} className="text-brand-700 underline">
                the page of the interview
              </Link>
              ; the AI model did not get that.
            </li>
            <li>
              Other parts of an application. This is only about the interview for this advert. For a
              general interview that you attached you can ask the company, but not here. Coding
              exercises get no scores from an AI model.
            </li>
          </ul>
        </Card>
      </div>
    </AppLayout>
  )
}
