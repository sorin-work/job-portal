import { router, useForm, usePoll } from '@inertiajs/react'
import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Card, Field, Select, TextArea } from '~/components/ui'
import {
  NOT_ENOUGH,
  SCORES,
  SCORE_MEANINGS,
  TOPIC_GAPS,
  scoreText,
  scoreThatCounts,
  type ScorecardStatus,
  type TopicScore,
} from '@domain/scorecard'
import { TEAM_HINT } from '@domain/data_export'

type Topic = TopicScore & {
  correction: {
    score: number | null
    reason: string | null
    by: string
    at: string
    beforeScoring: boolean
  } | null
}

export type Scorecard = {
  status: ScorecardStatus
  canScore: boolean
  paused: string | null
  note: string | null
  problem: string | null
  nextTryAt: string | null
  card: {
    current: boolean
    model: string | null
    scoredAt: string
    topics: Topic[]
  } | null
}

const time = (value: string) => new Date(value).toLocaleString()

function describe({ status, note, nextTryAt, paused }: Scorecard): string | null {
  if (paused) return paused
  switch (status) {
    case 'unscored':
      return note
    case 'running':
      return 'An AI model is reading the answers. This can take a few minutes, and the result shows up here by itself.'
    case 'waiting':
      return 'Not made yet. It is made by itself, usually within a quarter of an hour.'
    case 'retrying':
      return nextTryAt && new Date(nextTryAt) > new Date()
        ? `It did not work so far. The next try is after ${time(nextTryAt)}, by itself.`
        : 'It did not work so far. The next try is soon, by itself.'
    case 'failed':
      return 'It did not work after several tries, so nothing more happens by itself. The answers are below, and you can ask for another try.'
    case 'continued':
      return 'The candidate is continuing the interview. The scorecard is made again when it is over.'
    case 'ready':
    case 'outdated':
      return null
  }
}

function CorrectionForm(props: { url: string; place: number; topic: Topic; onClose: () => void }) {
  const { url, place, topic, onClose } = props
  const now = topic.correction ?? topic
  const form = useForm({
    score: now.score === null ? '' : String(now.score),
    reason: topic.correction?.reason ?? '',
  })
  const scoreName = `score-${place}`
  const reasonName = `reason-${place}`

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      score: data.score === '' ? null : Number(data.score),
      reason: data.reason,
    }))
    form.put(url, { preserveScroll: true, onSuccess: onClose })
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-md bg-slate-50 p-3">
      <Field label={`Your score for topic ${place + 1}`} name={scoreName} error={form.errors.score}>
        <Select
          name={scoreName}
          value={form.data.score}
          onChange={(e) => form.setData('score', e.target.value)}
        >
          <option value="">{NOT_ENOUGH}</option>
          {SCORES.map((score) => (
            <option key={score} value={score}>
              {score}: {SCORE_MEANINGS[score]}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Why"
        name={reasonName}
        error={form.errors.reason}
        hint={`Optional. Your team sees it. ${TEAM_HINT}`}
      >
        <TextArea
          name={reasonName}
          rows={2}
          maxLength={500}
          value={form.data.reason}
          onChange={(e) => form.setData('reason', e.target.value)}
        />
      </Field>
      <div className="flex gap-3">
        <Button disabled={form.processing}>Save</Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function TopicRow(props: { url: string; place: number; topic: Topic; editable: boolean }) {
  const { url, place, topic, editable } = props
  const [editing, setEditing] = useState(false)
  const { correction } = topic
  const suggested = `The AI model suggested: ${scoreText(topic.score)}`

  return (
    <section className="border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-sm font-semibold text-slate-900">
          {place + 1}. {topic.title}
        </h3>
        <p className="text-sm font-semibold text-slate-900">
          {scoreText(scoreThatCounts(topic, correction))}
          {correction || topic.score !== null ? (
            <span className="ml-2 text-xs font-normal text-slate-500">
              {correction ? 'corrected by your team' : 'suggested'}
            </span>
          ) : null}
        </p>
      </div>
      {correction ? (
        <div className="mt-2 rounded-md bg-slate-50 p-3 text-sm">
          {correction.reason ? (
            <p className="break-words whitespace-pre-line text-slate-800">{correction.reason}</p>
          ) : null}
          <p className="text-xs text-slate-500">
            {correction.by}, {time(correction.at)}
          </p>
          {correction.beforeScoring ? (
            <p className="mt-1 text-xs text-amber-700">
              The scorecard was made again after this. Please check that it still fits.
            </p>
          ) : null}
        </div>
      ) : null}
      {correction ? <p className="mt-2 text-sm text-slate-600">{suggested}</p> : null}
      {topic.gap ? <p className="mt-1 text-sm text-slate-600">{TOPIC_GAPS[topic.gap]}</p> : null}
      {topic.reason ? (
        <p className="mt-1 text-sm break-words text-slate-700">{topic.reason}</p>
      ) : null}
      {topic.quotes.length ? (
        <ul className="mt-2 space-y-2" aria-label="Quotes from the answers">
          {topic.quotes.map((quote) => (
            <li key={quote}>
              <blockquote className="border-l-2 border-brand-600 pl-3 text-sm break-words text-slate-800">
                “{quote}”
              </blockquote>
            </li>
          ))}
        </ul>
      ) : null}
      {!editable ? null : editing ? (
        <CorrectionForm url={url} place={place} topic={topic} onClose={() => setEditing(false)} />
      ) : (
        <div className="mt-2 space-x-4">
          <Button
            type="button"
            variant="link"
            aria-label={`${correction ? 'Change' : 'Correct'} the score of topic ${place + 1}`}
            onClick={() => setEditing(true)}
          >
            {correction ? 'Change' : 'Correct'}
          </Button>
          {correction ? (
            <Button
              type="button"
              variant="link"
              aria-label={`Remove the correction of topic ${place + 1}`}
              onClick={() => {
                if (confirm('Remove the correction? The suggestion of the AI model stays.')) {
                  router.delete(url, { preserveScroll: true })
                }
              }}
            >
              Remove correction
            </Button>
          ) : null}
        </div>
      )}
    </section>
  )
}

/**
 * What a model suggests about the interview, topic by topic. Apart from the
 * team's rating, and without a number for the whole. `general` when it is
 * about a general interview that is attached to the application.
 */
export default function ScorecardCard(props: {
  applicationId: number
  scorecard: Scorecard | null
  general?: { interviewId: number; label: string }
}) {
  const { applicationId, scorecard, general } = props
  const [asking, setAsking] = useState(false)
  const running = scorecard?.status === 'running'
  const poll = usePoll(
    3000,
    { only: [general ? 'generalInterviews' : 'scorecard'] },
    { autoStart: false }
  )
  useEffect(() => {
    if (!running) return
    poll.start()
    return () => poll.stop()
  }, [running])

  if (!scorecard) return null
  const { status, card, problem, canScore } = scorecard
  const url = `/employer/applications/${applicationId}/${general ? `general-interviews/${general.interviewId}` : 'scorecard'}`
  const text = describe(scorecard)

  return (
    <Card>
      <h2 className="mb-1 font-semibold">Suggested scores{general ? `: ${general.label}` : ''}</h2>
      <div role="status">{text ? <p className="text-sm text-slate-700">{text}</p> : null}</div>
      {problem && !running ? (
        <p className="mt-1 text-sm text-slate-600">
          {status === 'ready' ? 'Scoring it again did not work. ' : 'What went wrong: '}
          {problem}
        </p>
      ) : null}

      {card ? (
        <>
          {card.current ? null : (
            <div className="mt-2">
              <Alert kind="info">
                This scorecard is from before the candidate continued the interview. It misses the
                answers they gave since.
              </Alert>
            </div>
          )}
          <p className="mt-1 mb-4 text-xs text-slate-500">
            {card.model ? `Suggested by ${card.model}` : 'Made'} on {time(card.scoredAt)}. A model
            can be wrong: read the answers below before you rely on it. The quotes were checked
            against the answers, the reasons were not. This changes neither your team's rating nor
            the application.
          </p>
          <div className="space-y-4">
            {card.topics.map((topic, place) => (
              <TopicRow
                key={place}
                url={`${url}/topics/${place}`}
                place={place}
                topic={topic}
                editable={card.current}
              />
            ))}
          </div>
        </>
      ) : null}

      {canScore ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-4"
          disabled={asking}
          onClick={() => {
            const again = card?.current ? card.scoredAt : null
            if (
              again &&
              !confirm('Ask the AI model again? It replaces the suggestions. Corrections stay.')
            ) {
              return
            }
            router.post(
              url,
              { replaces: again },
              {
                preserveScroll: true,
                onStart: () => setAsking(true),
                onFinish: () => setAsking(false),
              }
            )
          }}
        >
          {card?.current ? 'Score again' : 'Score now'}
        </Button>
      ) : null}
    </Card>
  )
}
