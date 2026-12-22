import { Link } from '@inertiajs/react'
import { useEffect, useRef, useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'
import InterviewQuestion, { EarlierAnswers } from '~/components/interview_question'
import { PostFailed, postJson } from '~/lib/post_json'
import type { InterviewGuideCopy } from '@domain/interview'

type Question = { topic: number; followUp: boolean; body: string }
type Exchange = { topic: number; followUp: boolean; question: string; answer: string }

/**
 * The interview as a candidate sees it. The conversation lives in this page
 * only and is gone with it; the server stores nothing.
 */
export default function InterviewTrial(props: {
  job: { id: number; title: string }
  company: string
  guide: InterviewGuideCopy
}) {
  const { job, guide } = props
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [question, setQuestion] = useState<Question | null>(null)
  const [state, setState] = useState<'start' | 'waiting' | 'asking' | 'failed' | 'over'>('start')
  const [problem, setProblem] = useState('')
  const [left, setLeft] = useState(guide.minutes * 60)
  const askedAt = useRef(0)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  async function next(soFar: Exchange[]) {
    setState('waiting')
    const request = new AbortController()
    abort.current = request
    try {
      const result = await postJson<{ question: Question | null }>(
        `/employer/jobs/${job.id}/interview/trial`,
        { exchanges: soFar },
        request.signal
      )
      setQuestion(result.question)
      askedAt.current = Date.now()
      setState(result.question ? 'asking' : 'over')
    } catch (error) {
      if (request.signal.aborted) return
      setProblem(
        (error instanceof PostFailed && error.shown) || 'The next question did not arrive.'
      )
      setState('failed')
    }
  }

  function answer(text: string) {
    if (!text) return setState('over')
    const soFar = [
      ...exchanges,
      {
        topic: question!.topic,
        followUp: question!.followUp,
        question: question!.body,
        answer: text,
      },
    ]
    const remaining = left - (Date.now() - askedAt.current) / 1000
    setLeft(remaining)
    setExchanges(soFar)
    if (remaining <= 0) setState('over')
    else void next(soFar)
  }

  function restart() {
    setExchanges([])
    setQuestion(null)
    setLeft(guide.minutes * 60)
    void next([])
  }

  return (
    <AppLayout title={`Trial run: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/interview`}
        className="text-sm text-brand-700 hover:underline"
      >
        Back to the interview settings
      </Link>
      <h1 className="mb-4 text-2xl font-semibold">Trial run: {job.title}</h1>
      <div className="space-y-6">
        <Alert kind="info">
          You are answering as a candidate would. Nothing is stored, and a reload starts over.
        </Alert>
        {state === 'start' ? (
          <Card>
            {guide.introduction ? (
              <p className="mb-4 text-sm whitespace-pre-line text-slate-800">
                {guide.introduction}
              </p>
            ) : null}
            <p className="mb-4 text-sm text-slate-600">
              A candidate also reads who asks, what is stored and who reads it, and has to agree.
            </p>
            <Button type="button" onClick={() => void next([])}>
              Start the trial run
            </Button>
          </Card>
        ) : null}
        {state === 'asking' && question ? (
          <InterviewQuestion
            key={exchanges.length}
            number={exchanges.length + 1}
            about={`topic ${question.topic + 1} of ${guide.topics.length}${question.followUp ? ', follow-up' : ''}`}
            body={question.body}
            secondsLeft={left}
            sending={false}
            onSend={answer}
          />
        ) : null}
        {state === 'waiting' ? (
          <Card>
            <p role="status" className="text-slate-700">
              The next question is being written…
            </p>
          </Card>
        ) : null}
        {state === 'failed' ? (
          <>
            <Alert kind="error">{problem}</Alert>
            <Button type="button" onClick={() => void next(exchanges)}>
              Try again
            </Button>
          </>
        ) : null}
        {state === 'over' ? (
          <Card>
            <h2 className="mb-1 font-semibold">That was the interview</h2>
            <p className="mb-4 text-sm text-slate-600">
              {exchanges.length} questions about {guide.topics.length} topics. You would read the
              answers on the application.
            </p>
            <Button type="button" variant="secondary" onClick={restart}>
              Start over
            </Button>
          </Card>
        ) : null}
        {exchanges.length ? (
          <Card>
            <h2 className="mb-3 font-semibold">So far</h2>
            <EarlierAnswers answered={exchanges} />
          </Card>
        ) : null}
      </div>
    </AppLayout>
  )
}
