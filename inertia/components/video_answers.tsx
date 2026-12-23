import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import { Button, Card } from '~/components/ui'
import VideoPlayer from '~/components/video_player'
import { clockText } from '@domain/interview'

export type AnsweredQuestion = {
  prompt: string
  /** Planned, and taken from everybody. */
  limit: number
  longest: number
  answer: {
    id: number
    text: string | null
    video: { url: string; seconds: number } | null
  } | null
}

export type VideoAnswersProps = {
  hasQuestions: boolean
  active: boolean
  canAsk: boolean
  request: {
    askedAt: string
    expiresAt: string
    expired: boolean
    sentAt: string | null
    deleteVideosAt: string | null
    questions: AnsweredQuestion[] | null
  } | null
}

const date = (value: string) => new Date(value).toLocaleDateString()

/** On the form of an advert. */
export function VideoQuestionsHint({ jobId }: { jobId: number }) {
  return (
    <Card>
      <h2 className="mb-1 text-sm font-semibold text-slate-700">Video questions</h2>
      <p className="text-sm text-slate-600">
        You can ask single applicants two or three questions that they answer on video or in
        writing.{' '}
        <Link href={`/employer/jobs/${jobId}/video-questions`} className="text-brand-700 underline">
          Write the questions
        </Link>
      </p>
    </Card>
  )
}

/**
 * The questions of the company and what the applicant answered, or the button
 * to ask. An answer in writing looks the same as one on video, and nothing
 * says why somebody chose the one or the other.
 */
export default function VideoAnswers(props: {
  application: { id: number; name: string }
  jobId: number
  videoAnswers: VideoAnswersProps
}) {
  const { application, videoAnswers } = props
  const { request, hasQuestions, active, canAsk } = videoAnswers
  const [asking, setAsking] = useState(false)
  if (!request && !(hasQuestions && active)) return null

  return (
    <Card>
      <h2 className="mb-1 font-semibold">Your questions</h2>
      {request?.questions ? (
        <>
          <p className="mb-4 text-xs text-slate-500">
            Answered on {date(request.sentAt!)}. Applicants choose for each question whether they
            answer on video or in writing; both count the same. Go by what they say, not by their
            looks, their accent or the room.
            {request.deleteVideosAt
              ? ` Recordings are deleted on ${date(request.deleteVideosAt)}, or earlier if the applicant wants that. Please do not keep copies.`
              : ''}
          </p>
          <ol className="space-y-5 text-sm">
            {request.questions.map(({ prompt, answer }, index) => (
              <li key={index} className="space-y-2">
                <p className="font-medium text-slate-700">{prompt}</p>
                {answer?.video ? (
                  <>
                    <VideoPlayer
                      key={answer.id}
                      url={answer.video.url}
                      label={`Answer to: ${prompt}`}
                    />
                    <p className="text-xs text-slate-500">{clockText(answer.video.seconds)}</p>
                  </>
                ) : answer?.text ? (
                  <p className="break-words whitespace-pre-line text-slate-900">{answer.text}</p>
                ) : (
                  <p className="text-slate-500">There is no recording any more.</p>
                )}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="text-sm text-slate-600">
          {!request
            ? 'You can ask for answers to the questions of this advert. Applicants choose whether they answer on video or in writing.'
            : request.expired
              ? `Asked on ${date(request.askedAt)}. The time ran out on ${date(request.expiresAt)}.`
              : `Asked on ${date(request.askedAt)}. There is time until ${date(request.expiresAt)}.`}{' '}
          {canAsk ? (
            <Link
              href={`/employer/jobs/${props.jobId}/video-questions`}
              className="text-brand-700 underline"
            >
              See the questions
            </Link>
          ) : null}
        </p>
      )}
      {canAsk ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          disabled={asking}
          onClick={() =>
            router.post(
              `/employer/applications/${application.id}/video-questions`,
              {},
              {
                preserveScroll: true,
                onStart: () => setAsking(true),
                onFinish: () => setAsking(false),
              }
            )
          }
        >
          {request ? 'Ask again' : `Ask ${application.name}`}
        </Button>
      ) : null}
    </Card>
  )
}
