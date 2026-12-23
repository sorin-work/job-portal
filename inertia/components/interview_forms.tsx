import { Link } from '@inertiajs/react'
import type { ReactNode } from 'react'
import { Card } from '~/components/ui'
import { useMay } from '~/lib/use_may'
import type { FormBlock, KitTopic } from '@domain/interview_kit'
import type { TalkState } from '@domain/talk'

/** How the viewer stands to the forms about an applicant, and how many are sent. */
export type FormsStanding = {
  own: 'none' | 'draft' | 'sent'
  reads: boolean
  mayRead: boolean
  sent: number
  block: FormBlock | null
}

export type FormCorrection = {
  id: number
  topic: number | null
  words: string
  reason: string
  at: string
}

const linkClass = 'text-sm font-medium text-brand-700 underline'

export function formsText(sent: number) {
  if (sent === 0) return 'No form has been sent yet.'
  return sent === 1 ? 'One form has been sent.' : `${sent} forms have been sent.`
}

/** On the team's page of an applicant. */
export default function InterviewFormsCard(props: {
  applicationId: number
  jobId: number
  forms: FormsStanding
}) {
  const { own, sent, block } = props.forms
  // Interviewers write theirs and do not read those of the others.
  const readsOthers = useMay()('applicants.whole')
  const mayRead = props.forms.mayRead && readsOthers
  if (!readsOthers && block && own === 'none') return null
  if (block === 'erased' || (block === 'closed' && sent === 0)) return null
  const base = `/employer/applications/${props.applicationId}`

  return (
    <Card>
      <h2 className="mb-2 font-semibold">What people say after a talk</h2>
      <p className="mb-3 text-sm text-slate-600">
        {formsText(sent)}{' '}
        {mayRead
          ? null
          : own === 'draft'
            ? 'Yours is a draft that only you see.'
            : readsOthers
              ? 'Everybody writes their own before reading the others.'
              : 'Your colleagues who decide about the applicant read them.'}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {mayRead ? (
          <Link href={`${base}/forms`} className={linkClass}>
            Side by side
          </Link>
        ) : null}
        {own === 'sent' ? (
          <Link href={`${base}/form`} className={linkClass}>
            Your form
          </Link>
        ) : own === 'draft' ? (
          <Link href={`${base}/form`} className={linkClass}>
            Go on with your form
          </Link>
        ) : block === 'no_kit' && sent === 0 ? (
          <Link href={`/employer/jobs/${props.jobId}/interview-kit`} className={linkClass}>
            Write down what to ask
          </Link>
        ) : mayRead ? null : (
          <Link href={`${base}/form`} className={linkClass}>
            {block ? 'How to read them' : 'Write your form'}
          </Link>
        )}
      </div>
    </Card>
  )
}

/** On the page of a talk, once a time is booked. */
export function FormLink(props: { applicationId: number; talk: TalkState | undefined }) {
  if (props.talk !== 'booked' && props.talk !== 'over') return null
  return (
    <p className="text-sm">
      <Link href={`/employer/applications/${props.applicationId}/form`} className={linkClass}>
        The questions for this talk, and your form about it
      </Link>
    </p>
  )
}

/** In the line of links above the applicants of an advert. */
export function InterviewKitLink({ jobId }: { jobId: number }) {
  return (
    <>
      ·{' '}
      <Link
        href={`/employer/jobs/${jobId}/interview-kit`}
        className="text-brand-700 hover:underline"
      >
        Interview kit
      </Link>{' '}
    </>
  )
}

/** What to ask about a topic, and what to listen for. */
export function TopicHelp({ topic }: { topic: KitTopic }) {
  if (!topic.lookFor && !topic.questions.length) return null
  return (
    <div className="mb-3 space-y-2 text-sm text-slate-700">
      {topic.questions.length ? (
        <ul className="list-disc space-y-1 pl-5">
          {topic.questions.map((question, index) => (
            <li key={index} className="break-words">
              {question}
            </li>
          ))}
        </ul>
      ) : null}
      {topic.lookFor ? (
        <p className="break-words text-slate-600">A good answer shows: {topic.lookFor}</p>
      ) : null}
    </div>
  )
}

/** Something that was sent, with what its writer said differently later. */
export function Said(props: {
  words: string
  note: string
  corrections: FormCorrection[]
  children?: ReactNode
}) {
  return (
    <div className="space-y-2 text-sm">
      <p className="font-semibold text-slate-900">
        {props.words}
        {props.corrections.length ? (
          <span className="ml-2 text-xs font-normal text-slate-500">as sent</span>
        ) : null}
      </p>
      {props.note ? (
        <p className="break-words whitespace-pre-line text-slate-800">{props.note}</p>
      ) : null}
      {props.children}
      {props.corrections.map((correction) => (
        <div key={correction.id} className="border-l-2 border-amber-500 pl-3">
          <p className="text-xs text-amber-800">
            Corrected {new Date(correction.at).toLocaleString()}, when the other forms could be read
          </p>
          <p className="font-semibold text-slate-900">{correction.words}</p>
          <p className="break-words whitespace-pre-line text-slate-800">{correction.reason}</p>
        </div>
      ))}
    </div>
  )
}
