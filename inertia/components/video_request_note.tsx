import { Link } from '@inertiajs/react'
import { Card } from '~/components/ui'
import type { VideoRequestState } from '@domain/video_answer'

export type VideoRequestSummary = { id: number; state: VideoRequestState; expiresAt: string }

/** In the list of applications. */
export function VideoRequestLink({ id }: { id: number | null }) {
  if (id === null) return null
  return (
    <Link
      href={`/video-answers/${id}`}
      className="block text-sm font-medium text-brand-700 underline"
    >
      The company has a few questions for you
    </Link>
  )
}

/** On the page of an application. */
export default function VideoRequestNote({ request }: { request: VideoRequestSummary | null }) {
  if (!request) return null
  const { id, state, expiresAt } = request
  const text = {
    open: `The company has a few questions for you. You can answer on video or in writing until ${new Date(expiresAt).toLocaleDateString()}.`,
    hold: 'The company had a few questions for you. They are on hold at the moment.',
    sent: 'You have answered the questions of the company.',
    expired: 'The time to answer the questions of the company has run out.',
    closed: 'This application is closed, and so are the questions of the company.',
  }[state]
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Questions for you</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link href={`/video-answers/${id}`} className="text-sm font-medium text-brand-700 underline">
        {state === 'open' ? 'See the questions' : 'See or delete what you recorded'}
      </Link>
    </Card>
  )
}
