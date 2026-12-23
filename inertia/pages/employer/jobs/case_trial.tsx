import { Link } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea } from '~/components/ui'
import { Documents, SuggestionText, TaskText, type ShownDocument } from '~/components/case_parts'
import { PostFailed, postJson } from '~/lib/post_json'
import type { InterviewTopic } from '@domain/interview'
import type { TopicScore } from '@domain/scorecard'
import { CASE_ANSWER_MAX, wordsIn } from '@domain/written_case'

type Props = {
  job: { id: number; title: string }
  task: {
    title: string
    html: string
    minutes: number
    points: InterviewTopic[]
    documents: ShownDocument[]
  }
  canSuggest: boolean
}

/** The case as a candidate gets it, with an answer of one's own. Nothing here is stored. */
export default function CaseTrial({ job, task, canSuggest }: Props) {
  const [text, setText] = useState('')
  const [suggestions, setSuggestions] = useState<TopicScore[]>([])
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const words = wordsIn(text)

  /** One point after the other, so that something shows up early. */
  async function ask() {
    setAsking(true)
    setProblem(null)
    setSuggestions([])
    try {
      for (const point of task.points.keys()) {
        const { suggestion } = await postJson<{ suggestion: TopicScore }>(
          `/employer/jobs/${job.id}/case/trial`,
          { text, point }
        )
        setSuggestions((all) => [...all, suggestion])
      }
    } catch (error) {
      setProblem((error instanceof PostFailed && error.shown) || 'That did not work. Try again.')
    }
    setAsking(false)
  }

  return (
    <AppLayout title={`Try the case: ${job.title}`} wide>
      <Link
        href={`/employer/jobs/${job.id}/case`}
        className="text-sm text-brand-700 hover:underline"
      >
        Case to work through
      </Link>
      <h1 className="text-2xl font-semibold">Try the case yourself</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        This is what a candidate gets for {task.minutes} minutes. If you need longer than that,
        shorten it. Nothing you write here is stored.
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-semibold">{task.title}</h2>
          <TaskText html={task.html} />
          <Documents documents={task.documents} />
        </Card>
        <div className="space-y-4">
          <Card>
            <Field
              label="Your answer"
              name="answer"
              hint={`${words} ${words === 1 ? 'word' : 'words'}`}
            >
              <TextArea
                name="answer"
                rows={14}
                maxLength={CASE_ANSWER_MAX}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </Field>
          </Card>
          <Card>
            <h2 className="mb-1 font-semibold">What a good answer shows</h2>
            <p className="mb-3 text-sm text-slate-600">
              Read your answer next to this list. Candidates do not see it.
            </p>
            <ol className="space-y-4">
              {task.points.map((point, index) => (
                <li key={index} className="border-t border-slate-200 pt-3">
                  <p className="text-sm font-semibold">
                    {index + 1}. {point.title}
                  </p>
                  {point.lookFor ? <p className="text-sm text-slate-600">{point.lookFor}</p> : null}
                  {suggestions[index] ? (
                    <div className="mt-2">
                      <SuggestionText suggestion={suggestions[index]} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
            {canSuggest ? (
              <div className="mt-4 space-y-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={asking || words === 0}
                  onClick={() => void ask()}
                >
                  See what the AI model suggests
                </Button>
                <p role="status" className="text-sm text-slate-600">
                  {asking
                    ? `Reading point ${suggestions.length + 1} of ${task.points.length}…`
                    : ''}
                </p>
              </div>
            ) : null}
            {problem ? (
              <div className="mt-3">
                <Alert kind="error">{problem}</Alert>
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </AppLayout>
  )
}
