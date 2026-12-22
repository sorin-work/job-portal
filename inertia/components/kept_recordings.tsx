import { router } from '@inertiajs/react'
import { Button, Card } from '~/components/ui'
import { clockText } from '@domain/interview'

export type KeptRecording = { id: number; question: string; seconds: number; url: string }

/** A player that loads nothing before somebody presses play. */
export function Player(props: { url: string; seconds: number; label: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <audio
        controls
        preload="none"
        src={props.url}
        aria-label={props.label}
        className="h-10 max-w-full"
      />
      <span className="text-xs text-slate-500">{clockText(props.seconds)}</span>
    </span>
  )
}

export function deleteRecording(interviewId: number, id: number, onFinish?: () => void) {
  router.delete(`/interviews/${interviewId}/recordings/${id}`, { preserveScroll: true, onFinish })
}

/**
 * Recordings the candidate agreed to keep, for the team or, with the number
 * of the interview, for the candidate, who can delete them.
 */
export default function KeptRecordings(props: {
  recordings: KeptRecording[]
  note: string
  interviewId?: number
}) {
  const { recordings, interviewId } = props
  if (recordings.length === 0) return null
  return (
    <Card className="mt-6">
      <h2 className="mb-1 font-semibold">Recordings</h2>
      <p className="mb-4 text-xs text-slate-500">{props.note}</p>
      <ul className="space-y-4 text-sm">
        {recordings.map((recording) => (
          <li key={recording.id} className="space-y-2">
            <p className="whitespace-pre-line text-slate-700">{recording.question}</p>
            <div className="flex flex-wrap items-center gap-4">
              <Player
                url={recording.url}
                seconds={recording.seconds}
                label={`Answer to: ${recording.question}`}
              />
              {interviewId ? (
                <Button
                  type="button"
                  variant="link"
                  aria-label={`Delete the recording for: ${recording.question}`}
                  onClick={() => {
                    if (confirm('Delete this recording? Your written answer stays.')) {
                      deleteRecording(interviewId, recording.id)
                    }
                  }}
                >
                  Delete
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
