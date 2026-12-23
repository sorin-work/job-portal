import { Link, router } from '@inertiajs/react'
import { useEffect, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, TextArea } from '~/components/ui'
import type { AnsweredQuestion } from '~/components/video_answers'
import VideoPlayer from '~/components/video_player'
import VideoRecorder, { canRecordVideo } from '~/components/video_recorder'
import { clockText } from '@domain/interview'
import {
  VIDEO_KEEP_DAYS,
  VIDEO_REFUSALS,
  VIDEO_TERMS,
  VIDEO_TEXT_MAX,
  type VideoRequestState,
} from '@domain/video_answer'

type VideoRequest = {
  id: number
  applicationId: number
  state: VideoRequestState
  agreed: boolean
  expiresAt: string
  sentAt: string | null
  deleteVideosAt: string | null
  job: { title: string; company: string }
  introduction: string | null
  questions: AnsweredQuestion[]
}

const date = (value: string) => new Date(value).toLocaleDateString()

/** Whoever changes what happens to a video raises VIDEO_TERMS. */
function facts({ job, expiresAt }: VideoRequest): Array<[string, string]> {
  const { company } = job
  return [
    [
      'Who can watch',
      `The team of ${company}: everyone with an account for this company on this site. No other company and no other candidate can see it. The files are kept on the server of whoever runs this site.`,
    ],
    [
      'From when',
      `Only once you have pressed "Send my answers". Before that you can look at a recording, do it again or delete it, and ${company} does not see that you did.`,
    ],
    [
      'For how long',
      `${VIDEO_KEEP_DAYS} days from when you send it, then it is deleted. What you do not send is deleted when the time for these questions runs out, on ${date(expiresAt)}. You can delete a recording on this page at any time, also after sending it, without giving a reason. It also goes when you delete your account.`,
    ],
    [
      'What nobody does with it',
      'No program looks at it: nothing analyses your face, your voice, your feelings, how you look or where you are. Nothing writes down what you say and nothing gives you a score. People watch it. How well your application matches the advert does not change, with or without a video.',
    ],
    [
      'What we cannot rule out',
      `We offer ${company} no download and ask it not to keep copies, but we cannot stop someone who may watch a video from copying it.`,
    ],
  ]
}

function FactList({ request }: { request: VideoRequest }) {
  return (
    <dl className="space-y-3 text-sm">
      {facts(request).map(([term, text]) => (
        <div key={term}>
          <dt className="font-medium text-slate-700">{term}</dt>
          <dd className="text-slate-800">{text}</dd>
        </div>
      ))}
    </dl>
  )
}

function BeforeRecording({ request }: { request: VideoRequest }) {
  const [consent, setConsent] = useState(false)
  if (request.agreed) {
    return (
      <Card>
        <details>
          <summary className="cursor-pointer text-sm font-medium text-slate-700">
            What happens to your videos
          </summary>
          <div className="mt-4">
            <FactList request={request} />
          </div>
        </details>
      </Card>
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    router.post(
      `/video-answers/${request.id}/agree`,
      { consent, terms: VIDEO_TERMS },
      { preserveScroll: true }
    )
  }
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Before you record a video</h2>
      <p className="mb-4 text-sm text-slate-600">
        Only if you want to answer on video. To answer in writing you need not agree to anything
        here.
      </p>
      <FactList request={request} />
      <form onSubmit={submit} className="mt-5 space-y-4 border-t border-slate-200 pt-5">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>
            I have read this. I agree that the videos I send are stored for {VIDEO_KEEP_DAYS} days
            and that the team of {request.job.company} can watch them.
          </span>
        </label>
        <Button disabled={!consent}>I want to record videos</Button>
      </form>
    </Card>
  )
}

function Writing(props: {
  requestId: number
  question: number
  text: string
  replaces: boolean
  onClose: () => void
}) {
  const [text, setText] = useState(props.text)
  const [saving, setSaving] = useState(false)
  const name = `answer-${props.question}`

  function submit(event: FormEvent) {
    event.preventDefault()
    if (props.replaces && !confirm('Delete the recording and use this text instead?')) return
    router.post(
      `/video-answers/${props.requestId}/written`,
      { question: props.question, body: text },
      {
        preserveScroll: true,
        onStart: () => setSaving(true),
        onFinish: () => setSaving(false),
        // Refused with a message: what was typed stays in the box.
        onSuccess: (page) => {
          const { flash } = page.props as { flash?: { error?: string | null } }
          if (!flash?.error) props.onClose()
        },
      }
    )
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <label htmlFor={name} className="sr-only">
        Your answer in writing
      </label>
      <TextArea
        name={name}
        rows={6}
        maxLength={VIDEO_TEXT_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={saving || !text.trim()}>Save</Button>
        <Button type="button" variant="link" onClick={props.onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** One question. While it is open the answer is a draft that can be changed. */
function Question(props: {
  request: VideoRequest
  index: number
  supported: boolean
  /** Another question has the camera, or is being saved. */
  blocked: boolean
  onBusy: (busy: boolean) => void
}) {
  const { request, index, supported, blocked, onBusy } = props
  const { prompt, limit, longest, answer } = request.questions[index]
  const [mode, setMode] = useState<'record' | 'write' | null>(null)
  const open = request.state === 'open'

  function choose(next: typeof mode) {
    setMode(next)
    onBusy(next !== null)
  }
  useEffect(() => {
    if (!open && mode) choose(null)
  }, [open])

  function remove() {
    if (!answer) return
    const what = answer.video ? 'recording' : 'answer'
    const question = request.sentAt
      ? `Delete this recording for good? ${request.job.company} cannot watch it any more either.`
      : `Delete this ${what}?`
    if (confirm(question)) {
      router.delete(`/video-answers/${request.id}/answers/${answer.id}`, { preserveScroll: true })
    }
  }

  return (
    <Card>
      <h2 className="font-semibold">
        {index + 1}. {prompt}
      </h2>
      <p className="mb-4 text-xs text-slate-500">
        On video or in writing. About {clockText(limit)} is planned for a video, and up to{' '}
        {clockText(longest)} is fine for everybody.
      </p>
      {mode === 'record' ? (
        <VideoRecorder
          requestId={request.id}
          question={index}
          seconds={longest}
          onCancel={() => choose(null)}
          onDone={() => router.reload({ only: ['request'], onFinish: () => choose(null) })}
        />
      ) : mode === 'write' ? (
        <Writing
          requestId={request.id}
          question={index}
          text={answer?.text ?? ''}
          replaces={!!answer?.video}
          onClose={() => choose(null)}
        />
      ) : (
        <div className="space-y-4">
          {answer?.video ? (
            <VideoPlayer
              key={answer.id}
              url={answer.video.url}
              label={`Your answer to: ${prompt}`}
            />
          ) : answer?.text ? (
            <p className="text-sm break-words whitespace-pre-line text-slate-900">{answer.text}</p>
          ) : answer ? (
            <p className="text-sm text-slate-500">This recording is deleted.</p>
          ) : (
            <p className="text-sm text-slate-500">{open ? 'Not answered yet.' : 'Not answered.'}</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {open && request.agreed && supported ? (
              <Button
                type="button"
                variant="secondary"
                disabled={blocked}
                onClick={() => choose('record')}
              >
                {answer?.video
                  ? 'Record again'
                  : answer
                    ? 'Record a video instead'
                    : 'Record a video'}
              </Button>
            ) : null}
            {open && !request.agreed && supported ? (
              <span className="order-last text-sm text-slate-500">
                To record a video, agree to the explanation above first.
              </span>
            ) : null}
            {open ? (
              <Button
                type="button"
                variant="secondary"
                disabled={blocked}
                onClick={() => choose('write')}
              >
                {answer?.text
                  ? 'Change the text'
                  : answer
                    ? 'Answer in writing instead'
                    : 'Answer in writing'}
              </Button>
            ) : null}
            {answer && (answer.video || !request.sentAt) ? (
              <Button
                type="button"
                variant="link"
                disabled={blocked}
                aria-label={`Delete your answer to: ${prompt}`}
                onClick={remove}
              >
                Delete
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </Card>
  )
}

function Sending({ request, busy }: { request: VideoRequest; busy: boolean }) {
  const [sending, setSending] = useState(false)
  const missing = request.questions.filter((question) => !question.answer).length
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Send your answers</h2>
      <p className="mb-3 text-sm text-slate-600">
        {missing > 0
          ? `${missing} of ${request.questions.length} questions have no answer yet. If you would rather leave one out, say so in writing.`
          : `${request.job.company} sees your answers from then on. You cannot change them any more, but you can delete a video at any time.`}
      </p>
      <Button
        type="button"
        disabled={missing > 0 || busy || sending}
        onClick={() => {
          if (!confirm(`Send your answers to ${request.job.company}?`)) return
          router.post(
            `/video-answers/${request.id}/send`,
            {},
            { onStart: () => setSending(true), onFinish: () => setSending(false) }
          )
        }}
      >
        Send my answers
      </Button>
    </Card>
  )
}

export default function VideoAnswersPage({ request }: { request: VideoRequest }) {
  // Whether the browser can is only known there, and does not change.
  const [supported, setSupported] = useState(true)
  useEffect(() => setSupported(canRecordVideo()), [])
  const [busy, setBusy] = useState<number | null>(null)
  const { state, job } = request
  const open = state === 'open'

  return (
    <AppLayout title={`Questions: ${job.title}`}>
      <Link
        href={`/applications/${request.applicationId}`}
        className="text-sm text-brand-700 hover:underline"
      >
        Your application for {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Questions from {job.company}</h1>
      <div className="mt-2 space-y-6">
        {state === 'sent' ? (
          <p className="text-sm text-slate-600">
            You sent your answers on {date(request.sentAt!)}.
            {request.deleteVideosAt
              ? ` The videos are deleted on ${date(request.deleteVideosAt)}. You can delete them earlier here.`
              : ''}
          </p>
        ) : open ? (
          <p className="text-sm text-slate-600">
            Answer each question on video or in writing, whichever you prefer. {job.company} is told
            that both count the same, and not why you chose one of them. There is time until{' '}
            {date(request.expiresAt)}, and you can stop and come back.
          </p>
        ) : (
          <Alert kind="info">{VIDEO_REFUSALS[state]}</Alert>
        )}
        {request.introduction ? (
          <Card>
            <h2 className="mb-2 font-semibold">From {job.company}</h2>
            <p className="text-sm whitespace-pre-line text-slate-800">{request.introduction}</p>
          </Card>
        ) : null}
        {open && !supported ? (
          <Alert kind="info">
            This browser cannot record a video, or this page was not opened over https. You can
            answer in writing.
          </Alert>
        ) : null}
        {open && supported ? <BeforeRecording request={request} /> : null}
        {request.questions.map((_, index) => (
          <Question
            key={index}
            request={request}
            index={index}
            supported={supported}
            blocked={busy !== null && busy !== index}
            onBusy={(now) => setBusy(now ? index : null)}
          />
        ))}
        {open ? <Sending request={request} busy={busy !== null} /> : null}
      </div>
    </AppLayout>
  )
}
