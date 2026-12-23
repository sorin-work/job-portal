import { Link, router, useForm, usePoll } from '@inertiajs/react'
import { useEffect, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select, TextArea } from '~/components/ui'
import { describeCase, type CaseState } from '~/components/case_card'
import {
  Documents,
  FileLink,
  SuggestionText,
  TaskText,
  levelText,
  type CaseFile,
  type ShownDocument,
} from '~/components/case_parts'
import { formatCalendarDate } from '@domain/availability'
import { NOT_ENOUGH, SCORES, type ScorecardStatus, type TopicScore } from '@domain/scorecard'
import { LEVEL_MEANINGS, LEVEL_REASON_MAX } from '@domain/written_case'

type Suggestions = {
  status: ScorecardStatus | 'unreadable'
  shown: boolean
  canSuggest: boolean
  paused: string | null
  note: string | null
  unreadable: string | null
  problem: string | null
  retriesLater: boolean
  model: string | null
  suggestedOn: string | null
  round: number | null
  current: boolean
}

type Point = {
  title: string
  lookFor: string | null
  suggestion: TopicScore | null
  level: {
    level: number | null
    reason: string | null
    by: string
    on: string
    beforeEnd: boolean
  } | null
}

type Report = {
  title: string
  html: string
  documents: ShownDocument[]
  answer: string | null
  file: CaseFile | null
  hasAnswer: boolean
  suggestions: Suggestions | null
  points: Point[]
}

type Props = {
  application: { id: number; name: string }
  job: { id: number; title: string }
  answer: CaseState & { report: Report | null }
}

function describe(suggestions: Suggestions): string | null {
  const { status, note, unreadable, paused, retriesLater } = suggestions
  if (paused) return paused
  switch (status) {
    case 'unscored':
      return note
    case 'unreadable':
      return `No model suggests anything here, because the file could not be read. ${unreadable} Please read it yourself: this says nothing about the answer.`
    case 'running':
      return 'An AI model is reading the answer. This can take a few minutes, and the result shows up here by itself.'
    case 'waiting':
      return 'No suggestions yet. They are made by themselves, usually within a quarter of an hour.'
    case 'retrying':
      return `Asking the AI model did not work so far. The next try is ${retriesLater ? 'later' : 'soon'}, by itself.`
    case 'failed':
      return 'Asking the AI model did not work after several tries, so nothing more happens by itself.'
    case 'continued':
      return 'The candidate is continuing the case.'
    case 'outdated':
      return 'The suggestions are about an earlier answer. The candidate went on since.'
    case 'ready':
      return null
  }
}

function LevelForm(props: {
  url: string
  place: number
  level: Point['level']
  onClose: () => void
}) {
  const { url, place, level, onClose } = props
  const form = useForm({
    // Not filled in from the suggestion: people should read before they choose.
    level: level ? (level.level === null ? 'none' : String(level.level)) : '',
    reason: level?.reason ?? '',
  })
  const levelName = `level-${place}`
  const reasonName = `reason-${place}`

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      level: data.level === 'none' ? null : Number(data.level),
      reason: data.reason,
    }))
    form.put(url, { preserveScroll: true, onSuccess: onClose })
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-md bg-slate-50 p-3">
      <Field label={`Your level for point ${place + 1}`} name={levelName} error={form.errors.level}>
        <Select
          name={levelName}
          value={form.data.level}
          onChange={(event) => form.setData('level', event.target.value)}
          required
        >
          <option value="" disabled>
            Choose
          </option>
          {SCORES.map((score) => (
            <option key={score} value={score}>
              {score}: {LEVEL_MEANINGS[score]}
            </option>
          ))}
          <option value="none">{NOT_ENOUGH}</option>
        </Select>
      </Field>
      <Field
        label="Why"
        name={reasonName}
        error={form.errors.reason}
        hint="Optional. Your team sees it, the candidate does not."
      >
        <TextArea
          name={reasonName}
          rows={2}
          maxLength={LEVEL_REASON_MAX}
          value={form.data.reason}
          onChange={(event) => form.setData('reason', event.target.value)}
        />
      </Field>
      <div className="flex gap-3">
        <Button disabled={form.processing || form.data.level === ''}>Save</Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function PointRow({ url, place, point }: { url: string; place: number; point: Point }) {
  const [editing, setEditing] = useState(false)
  const { level, suggestion } = point
  return (
    <li className="border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold text-slate-900">
        {place + 1}. {point.title}
      </h3>
      {point.lookFor ? <p className="text-sm text-slate-600">{point.lookFor}</p> : null}
      {level ? (
        <div className="mt-2 rounded-md bg-slate-50 p-3 text-sm">
          <p className="font-semibold text-slate-900">{levelText(level.level)}</p>
          {level.reason ? (
            <p className="break-words whitespace-pre-line text-slate-800">{level.reason}</p>
          ) : null}
          <p className="text-xs text-slate-500">
            {level.by}, {formatCalendarDate(level.on)}
          </p>
          {level.beforeEnd ? (
            <p className="mt-1 text-xs text-amber-700">
              The candidate went on after this. Please check that it still fits.
            </p>
          ) : null}
        </div>
      ) : null}
      {suggestion ? (
        <div className="mt-2">
          <SuggestionText suggestion={suggestion} />
        </div>
      ) : null}
      {editing ? (
        <LevelForm url={url} place={place} level={level} onClose={() => setEditing(false)} />
      ) : (
        <div className="mt-2 space-x-4">
          <Button
            type="button"
            variant="link"
            aria-label={`${level ? 'Change' : 'Give'} the level of point ${place + 1}`}
            onClick={() => setEditing(true)}
          >
            {level ? 'Change' : 'Give a level'}
          </Button>
          {level ? (
            <Button
              type="button"
              variant="link"
              aria-label={`Remove the level of point ${place + 1}`}
              onClick={() => {
                if (confirm('Remove this level?')) router.delete(url, { preserveScroll: true })
              }}
            >
              Remove
            </Button>
          ) : null}
        </div>
      )}
    </li>
  )
}

function SuggestionsNote({ page, suggestions }: { page: string; suggestions: Suggestions }) {
  const [asking, setAsking] = useState(false)
  const { status, shown, problem, round, canSuggest } = suggestions
  const running = status === 'running'
  const poll = usePoll(3000, { only: ['answer'] }, { autoStart: false })
  useEffect(() => {
    if (!running) return
    poll.start()
    return () => poll.stop()
  }, [running])
  const text = describe(suggestions)

  return (
    <div className="mt-3 space-y-2 text-sm">
      <div role="status">{text ? <p className="text-slate-700">{text}</p> : null}</div>
      {problem && !running ? <p className="text-slate-600">What went wrong: {problem}</p> : null}
      {shown ? (
        <p className="text-xs text-slate-500">
          Suggested by {suggestions.model ?? 'an AI model'} on{' '}
          {formatCalendarDate(suggestions.suggestedOn!)}. A model can be wrong: read the answer
          before you rely on it. The quotes were checked against the answer, the reasons were not.
        </p>
      ) : null}
      {canSuggest ? (
        <Button
          type="button"
          variant="secondary"
          disabled={asking}
          onClick={() => {
            const question =
              'Ask the AI model again? It replaces the suggestions. Your levels stay as they are.'
            if (round && !confirm(question)) return
            router.post(
              `${page}/suggestions`,
              { replaces: round },
              {
                preserveScroll: true,
                onStart: () => setAsking(true),
                onFinish: () => setAsking(false),
              }
            )
          }}
        >
          {round ? 'Suggest again' : 'Suggest scores now'}
        </Button>
      ) : null}
    </div>
  )
}

/** What an applicant handed in, next to the list of what a good answer shows. */
export default function ApplicantCase({ application, job, answer }: Props) {
  const { attempt, report } = answer
  const page = `/employer/applications/${application.id}/case`
  return (
    <AppLayout title={`Case: ${application.name}`} wide>
      <Link
        href={`/employer/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {application.name}
      </Link>
      <h1 className="text-2xl font-semibold">Case: {application.name}</h1>
      <p className="mb-4 text-slate-600">{job.title}</p>

      {!attempt ? (
        <Alert kind="info">No case was sent to this applicant.</Alert>
      ) : (
        <p className="mb-6 text-sm text-slate-800">{describeCase(attempt)}</p>
      )}
      {report ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <Card>
              <h2 className="mb-3 font-semibold">The answer</h2>
              {report.answer ? (
                <p className="text-sm break-words whitespace-pre-line text-slate-800">
                  {report.answer}
                </p>
              ) : null}
              {report.file ? (
                <p className={report.answer ? 'mt-4 text-sm' : 'text-sm'}>
                  Handed in as a file: <FileLink file={report.file} />
                </p>
              ) : null}
              {report.hasAnswer ? null : (
                <p className="text-sm text-slate-500">Nothing was handed in.</p>
              )}
            </Card>
            <Card>
              <details>
                <summary className="cursor-pointer font-semibold">
                  The case as it was when they started
                </summary>
                <h3 className="mt-3 mb-2 text-sm font-semibold">{report.title}</h3>
                <TaskText html={report.html} />
                <Documents documents={report.documents} />
              </details>
            </Card>
          </div>
          <Card>
            <h2 className="mb-1 font-semibold">What a good answer shows</h2>
            <p className="text-sm text-slate-600">
              Give a level for each point. There is no number for the whole, and nothing here moves
              the application.
            </p>
            {report.suggestions ? (
              <SuggestionsNote page={page} suggestions={report.suggestions} />
            ) : null}
            <ol className="mt-4 space-y-4">
              {report.points.map((point, place) => (
                <PointRow key={place} url={`${page}/points/${place}`} place={place} point={point} />
              ))}
            </ol>
          </Card>
        </div>
      ) : null}
    </AppLayout>
  )
}
