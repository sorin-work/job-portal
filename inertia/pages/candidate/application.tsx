import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card } from '~/components/ui'
import ProfileCopy, { type ProfileCopyData } from '~/components/profile_copy'
import StatusBadge from '~/components/status_badge'
import { AttachedInterviews, type AttachedInterview } from '~/components/general_attachments'
import { CaseNote, type CaseLink } from '~/components/case_card'
import { ExerciseNote, type ExerciseLink } from '~/components/exercise_card'
import VideoRequestNote, { type VideoRequestSummary } from '~/components/video_request_note'
import { OwnReferral, type OwnReferralData } from '~/components/referrals'
import { OwnSource } from '~/components/embedded_jobs'
import { PlaceNote, type PlaceLink } from '~/components/project_places'
import { OfferNote, type OfferLine } from '~/components/offer'
import { TalkNote, type TalkSummary } from '~/components/talk_card'
import { EngagementNote, type EngagementNoteData } from '~/components/work'
import { JudgementNote, type JudgementLink } from '~/components/look_again'
import { RejectionNote } from '~/components/rejection'
import { PreferenceList } from '~/components/work_preferences'
import { companyWithClient } from '@domain/house'
import type { SharedPreferences } from '@domain/availability'
import type { ApplicationSource } from '@domain/embedded_jobs'

type Props = {
  application: {
    id: number
    status: string
    statusLabel: string
    createdAt: string
    coverLetter: string | null
    preferences: SharedPreferences | null
    cv: { name: string; url: string } | null
    profile: ProfileCopyData | null
    answers: Array<{ prompt: string; answer: string }>
    history: Array<{ id: number; label: string; at: string }>
    canWithdraw: boolean
    job: { title: string; path: string; company: string; client: string | null }
  }
  interview: {
    id: number
    status: 'invited' | 'active' | 'finished' | 'person'
    expired: boolean
    expiresAt: string
    /** Of a wish to talk to a person instead. */
    answered: boolean
  } | null
  judgement: JudgementLink
  generalInterviews: AttachedInterview[]
  exercise: ExerciseLink
  writtenCase: CaseLink
  videoRequest: VideoRequestSummary | null
  referral: OwnReferralData | null
  source: ApplicationSource | null
  place: PlaceLink
  offer: OfferLine | null
  talk: TalkSummary
  work: EngagementNoteData
  rejection: { reason: string | null; message: string | null } | null
}

function InterviewNote(props: { interview: NonNullable<Props['interview']>; closed: boolean }) {
  const { id, status, expired, expiresAt, answered } = props.interview
  const open = !props.closed && !expired && (status === 'invited' || status === 'active')
  const text = {
    invited: expired
      ? 'The invitation to the written interview has run out.'
      : `You are invited to a written interview. You can take it at any hour until ${new Date(expiresAt).toLocaleDateString()}.`,
    active: 'You have started the interview. You can go on where you stopped.',
    finished: 'You have taken the written interview.',
    person: `You asked to talk to a person instead of the written interview. ${
      answered ? 'The company has answered.' : 'The company has not answered yet.'
    }`,
  }[status]
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Interview</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link href={`/interviews/${id}`} className="text-sm font-medium text-brand-700 underline">
        {open ? 'Open the interview' : 'See the interview'}
      </Link>
    </Card>
  )
}

export default function CandidateApplication(props: Props) {
  const { application, interview, exercise, videoRequest } = props
  return (
    <AppLayout title={`Application: ${application.job.title}`}>
      <Link href="/applications" className="text-sm text-brand-700 hover:underline">
        Your applications
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">
          <Link href={application.job.path} className="hover:underline">
            {application.job.title}
          </Link>
        </h1>
        <StatusBadge status={application.status} label={application.statusLabel} />
      </div>
      <p className="-mt-4 mb-6 text-slate-600">
        {companyWithClient(application.job.company, application.job.client)}
      </p>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-6 md:col-span-2">
          <RejectionNote company={application.job.company} rejection={props.rejection} />
          <Card>
            <h2 className="mb-2 font-semibold">What you sent</h2>
            {application.cv ? (
              <p className="mb-3 text-sm">
                CV:{' '}
                <a href={application.cv.url} className="text-brand-700 underline">
                  {application.cv.name}
                </a>
              </p>
            ) : null}
            {application.coverLetter ? (
              <p className="text-sm whitespace-pre-line text-slate-800">
                {application.coverLetter}
              </p>
            ) : (
              <p className="text-sm text-slate-500">No cover letter.</p>
            )}
            {application.answers.length > 0 ? (
              <dl className="mt-4 space-y-2 text-sm">
                {application.answers.map((answer) => (
                  <div key={answer.prompt}>
                    <dt className="font-medium text-slate-700">{answer.prompt}</dt>
                    <dd className="whitespace-pre-line">{answer.answer}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {application.preferences ? (
              <div className="mt-4">
                <PreferenceList preferences={application.preferences} />
              </div>
            ) : null}
          </Card>
          {application.profile ? (
            <Card>
              <h2 className="mb-1 font-semibold">Your profile when you applied</h2>
              <p className="mb-3 text-xs text-slate-500">
                The employer keeps seeing this copy if you change your profile.
              </p>
              <ProfileCopy profile={application.profile} />
            </Card>
          ) : null}
        </div>
        <aside className="space-y-6">
          <OfferNote offer={props.offer} />
          <TalkNote talk={props.talk} />
          <EngagementNote side="contractor" applicationId={application.id} work={props.work} />
          {interview ? (
            <InterviewNote interview={interview} closed={!application.canWithdraw} />
          ) : null}
          <JudgementNote judgement={props.judgement} />
          <AttachedInterviews
            applicationId={application.id}
            company={application.job.company}
            interviews={props.generalInterviews}
          />
          <ExerciseNote exercise={exercise} closed={!application.canWithdraw} />
          <CaseNote link={props.writtenCase} closed={!application.canWithdraw} />
          <VideoRequestNote request={videoRequest} />
          <OwnReferral referral={props.referral} company={application.job.company} />
          <OwnSource source={props.source} company={application.job.company} />
          <PlaceNote place={props.place} />
          <Card>
            <h2 className="mb-3 font-semibold">Progress</h2>
            <ol className="space-y-2 text-sm">
              {application.history.map((step) => (
                <li key={step.id}>
                  <span className="font-medium">{step.label}</span>
                  <span className="block text-xs text-slate-500">
                    {new Date(step.at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
          {application.canWithdraw ? (
            <Card>
              <p className="mb-3 text-sm text-slate-600">
                Changed your mind? Withdrawing tells the employer you are no longer interested.
              </p>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  if (confirm('Withdraw this application? This cannot be undone.')) {
                    router.post(`/applications/${application.id}/withdraw`)
                  }
                }}
              >
                Withdraw application
              </Button>
            </Card>
          ) : null}
        </aside>
      </div>
    </AppLayout>
  )
}
