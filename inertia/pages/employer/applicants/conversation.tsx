import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import ProfileCopy, { type ProfileCopyData } from '~/components/profile_copy'
import StatusBadge from '~/components/status_badge'
import { whenOf, type Span } from '~/components/talk_card'
import { deviceZone } from '~/components/time_zone'
import { Alert, Card } from '~/components/ui'
import InterviewFormsCard, { type FormsStanding } from '~/components/interview_forms'
import { Notes, Stars } from '~/pages/employer/applicants/show'
import { formatCalendarDate, formatTimeZone } from '@domain/availability'
import { TALK_PLACES, listNames, type TalkPlace, type TalkState } from '@domain/talk'

export type OwnTalk = {
  state: TalkState
  booked: Span | null
  minutes: number
  placeKind: TalkPlace
  place: string
  message: string | null
  people: string[]
}

type Props = {
  application: {
    id: number
    name: string
    headline: string | null
    stage: string
    status: string
    createdAt: string
    anonymised: boolean
    coverLetter: string | null
    profile: ProfileCopyData | null
    availableFrom: string | null
    hoursPerWeek: number | null
    timeZone: string | null
    cv: { name: string; url: string } | null
    notes: Array<{ id: number; body: string; at: string; mine: boolean }>
    rating: number | null
  }
  job: string
  jobId: number
  talk: OwnTalk | null
  interviewForms: FormsStanding
}

function Talk({ talk, name }: { talk: OwnTalk | null; name: string }) {
  if (!talk) {
    return <p className="text-sm text-slate-600">No talk is arranged with you.</p>
  }
  const when = talk.booked && whenOf(talk.booked, deviceZone())
  if (talk.state === 'cancelled') {
    return <p className="text-sm text-slate-600">The talk is cancelled.</p>
  }
  if (talk.state === 'over')
    return <p className="text-sm">You had a talk{when ? `, ${when}` : ''}.</p>
  return (
    <div className="space-y-2 text-sm">
      <p>
        {when ?? `${name} picks one of the times your colleagues offer. You get an email then.`}
      </p>
      <p className="text-slate-600">
        {talk.minutes} minutes with {listNames(talk.people)}
      </p>
      <p>
        {TALK_PLACES[talk.placeKind]}:{' '}
        {talk.placeKind === 'link' ? (
          <a href={talk.place} className="break-all text-brand-700 underline" rel="noreferrer">
            {talk.place}
          </a>
        ) : (
          <span className="break-words">{talk.place}</span>
        )}
      </p>
      {talk.message ? (
        <p className="break-words whitespace-pre-line text-slate-700">{talk.message}</p>
      ) : null}
    </div>
  )
}

/** An applicant for somebody who was asked to talk to them. */
export default function Conversation(props: Props) {
  const { application, job, talk } = props
  return (
    <AppLayout title={`${application.name}: ${job}`} wide>
      <Link href="/employer" className="text-sm text-brand-700 hover:underline">
        Your applicants
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold break-words">{application.name}</h1>
        <StatusBadge status={application.status} label={application.stage} />
      </div>
      <p className="mb-6 text-sm text-slate-600">{job}</p>
      {application.anonymised ? (
        <div className="mb-4">
          <Alert kind="info">
            The candidate deleted their account. Their details and documents were removed.
          </Alert>
        </div>
      ) : null}
      <div className="grid gap-6 md:grid-cols-3">
        <div className="min-w-0 space-y-6 md:col-span-2">
          <Card>
            <h2 className="mb-2 font-semibold">Cover letter</h2>
            {application.coverLetter ? (
              <p className="text-sm break-words whitespace-pre-line text-slate-800">
                {application.coverLetter}
              </p>
            ) : (
              <p className="text-sm text-slate-500">No cover letter.</p>
            )}
          </Card>
          {application.profile ? (
            <Card>
              <h2 className="mb-1 font-semibold">Profile</h2>
              <p className="mb-3 text-xs text-slate-500">As it was when they applied.</p>
              <ProfileCopy profile={application.profile} />
            </Card>
          ) : null}
          <Notes
            application={application}
            title="Your notes"
            hint="Your colleagues who decide about the applicant read them. You see only your own."
          />
        </div>
        <aside className="space-y-6">
          <Card>
            <h2 className="mb-2 font-semibold">Your talk</h2>
            <Talk talk={talk} name={application.name} />
          </Card>
          <InterviewFormsCard
            applicationId={application.id}
            jobId={props.jobId}
            forms={props.interviewForms}
          />
          <Card>
            <dl className="space-y-2 text-sm">
              {application.headline ? (
                <div>
                  <dt className="text-slate-500">Headline</dt>
                  <dd className="break-words">{application.headline}</dd>
                </div>
              ) : null}
              {application.cv ? (
                <div>
                  <dt className="text-slate-500">CV</dt>
                  <dd>
                    <a href={application.cv.url} className="break-all text-brand-700 underline">
                      {application.cv.name}
                    </a>
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-slate-500">Applied</dt>
                <dd>{new Date(application.createdAt).toLocaleDateString()}</dd>
              </div>
              {application.availableFrom ? (
                <div>
                  <dt className="text-slate-500">Can start</dt>
                  <dd>{formatCalendarDate(application.availableFrom)}</dd>
                </div>
              ) : null}
              {application.hoursPerWeek ? (
                <div>
                  <dt className="text-slate-500">Hours per week</dt>
                  <dd>{application.hoursPerWeek}</dd>
                </div>
              ) : null}
              {application.timeZone ? (
                <div>
                  <dt className="text-slate-500">Time zone</dt>
                  <dd>{formatTimeZone(application.timeZone)}</dd>
                </div>
              ) : null}
            </dl>
          </Card>
          <Card>
            <h2 className="mb-2 font-semibold">Your rating</h2>
            <Stars applicationId={application.id} value={application.rating} />
            <p className="mt-2 text-sm text-slate-600">
              What others think is not shown, so that you make up your own mind.
            </p>
          </Card>
        </aside>
      </div>
    </AppLayout>
  )
}
