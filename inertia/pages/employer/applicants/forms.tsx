import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Said, type FormCorrection } from '~/components/interview_forms'
import { Alert, Card } from '~/components/ui'
import {
  SCORE_MEANINGS,
  TOPIC_GAPS,
  scoreText,
  scoreThatCounts,
  type Score,
  type TopicScore,
} from '@domain/scorecard'
import { listNames } from '@domain/talk'

type Suggested = TopicScore & {
  correction: { score: number | null; reason: string | null; by: string } | null
}

type Answer = {
  words: string
  note: string
  lookFor: string | null
  corrections: FormCorrection[]
}

type Props = {
  application: { id: number; name: string; job: { id: number; title: string } }
  reads: boolean
  readers: string[]
  scorecard: { current: boolean; model: string | null } | null
  forms: Array<{
    id: number
    name: string
    mine: boolean
    sentAt: string
    recommendation: string
    reason: string
    corrections: FormCorrection[]
  }>
  topics: Array<{ title: string; suggested: Suggested | null; answers: Array<Answer | null> }>
}

const columns = 'grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]'

function ModelSays({ topic, current }: { topic: Suggested; current: boolean }) {
  const score = scoreThatCounts(topic, topic.correction)
  return (
    <div className="space-y-2 rounded-md bg-slate-50 p-3 text-sm">
      <h3 className="text-xs text-slate-500">
        AI model, about the written interview{current ? '' : ' before it was continued'}
      </h3>
      <p className="font-semibold text-slate-900">
        {scoreText(score)}
        {score === null ? null : (
          <span className="font-normal text-slate-700">: {SCORE_MEANINGS[score as Score]}</span>
        )}
      </p>
      {topic.correction ? (
        <p className="break-words text-slate-700">
          Corrected by {topic.correction.by}; the model suggested {scoreText(topic.score)}.{' '}
          {topic.correction.reason}
        </p>
      ) : null}
      {topic.gap ? <p className="text-slate-600">{TOPIC_GAPS[topic.gap]}</p> : null}
      {topic.reason ? <p className="break-words text-slate-700">{topic.reason}</p> : null}
      {topic.quotes.map((quote) => (
        <blockquote
          key={quote}
          className="border-l-2 border-brand-600 pl-3 break-words text-slate-800"
        >
          “{quote}”
        </blockquote>
      ))}
    </div>
  )
}

export default function InterviewFormsPage(props: Props) {
  const { application, reads, readers, scorecard, forms, topics } = props
  const url = `/employer/applications/${application.id}`
  return (
    <AppLayout title={`Forms about ${application.name}`} wide>
      <Link href={url} className="text-sm text-brand-700 hover:underline">
        {application.name}, {application.job.title}
      </Link>
      <h1 className="text-2xl font-semibold">What was said about {application.name}</h1>
      <p className="mt-1 mb-6 max-w-3xl text-sm text-slate-600">
        Everybody wrote their form before they could read the others.
        {scorecard
          ? ' The scores of the AI model are about the written interview, another conversation than the ones people had. Some may have read them before they wrote.'
          : ''}{' '}
        Nothing here is added up: where people disagree, talk about it.
      </p>

      <div className="space-y-6">
        {reads ? (
          <Alert kind="info">
            You read without having written a form, so you cannot write one about {application.name}{' '}
            any more.{' '}
            {forms.length === 0 ? (
              <button
                type="button"
                className="font-medium underline"
                onClick={() => router.delete(`${url}/forms/reading`)}
              >
                Nothing was sent yet, so I can still write one after all
              </button>
            ) : null}
          </Alert>
        ) : null}

        <Card>
          <h2 className="mb-4 font-semibold">Recommendations</h2>
          {forms.length ? (
            <div className={columns}>
              {forms.map((form) => (
                <section key={form.id} className="rounded-md border border-slate-200 p-3">
                  <h3 className="mb-2 text-xs text-slate-500">
                    {form.name}
                    {form.mine ? ' (you)' : ''}, {new Date(form.sentAt).toLocaleString()}
                  </h3>
                  <Said
                    words={form.recommendation}
                    note={form.reason}
                    corrections={form.corrections}
                  />
                </section>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-600">No form has been sent yet.</p>
          )}
        </Card>

        {topics.map((topic, index) => {
          const written = topic.answers.filter((answer) => answer !== null)
          // Usually the same for all; if not, each says what its writer had.
          const same = written.every(({ lookFor }) => lookFor === written[0].lookFor)
          return (
            <Card key={index}>
              <h2 className="font-semibold">{topic.title}</h2>
              {same && written[0]?.lookFor ? (
                <p className="mt-1 text-sm text-slate-600">
                  A good answer shows: {written[0].lookFor}
                </p>
              ) : null}
              <div className={`mt-4 ${columns}`}>
                {topic.suggested ? (
                  <ModelSays topic={topic.suggested} current={scorecard!.current} />
                ) : null}
                {topic.answers.map((answer, place) =>
                  answer ? (
                    <section
                      key={forms[place].id}
                      className="rounded-md border border-slate-200 p-3"
                    >
                      <h3 className="mb-2 text-xs text-slate-500">
                        {forms[place].name}
                        {forms[place].mine ? ' (you)' : ''}
                      </h3>
                      <Said
                        words={answer.words}
                        note={answer.note}
                        corrections={answer.corrections}
                      >
                        {!same && answer.lookFor ? (
                          <p className="text-xs text-slate-500">
                            Their kit said that a good answer shows: {answer.lookFor}
                          </p>
                        ) : null}
                      </Said>
                    </section>
                  ) : null
                )}
              </div>
              {written.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600">
                  Only in the written interview. No form has a topic with this name.
                </p>
              ) : null}
            </Card>
          )
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <p>
            {readers.length
              ? `Reading without a form of their own: ${listNames(readers)}.`
              : 'Nobody reads this without a form of their own.'}
          </p>
          {forms.length ? (
            <a href={`${url}/forms.csv`} className="font-medium text-brand-700 underline">
              Download the forms as CSV
            </a>
          ) : null}
        </div>
      </div>
    </AppLayout>
  )
}
