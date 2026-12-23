import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, TextArea, cx } from '~/components/ui'
import ProfileCopy, { type ProfileCopyData } from '~/components/profile_copy'
import { ApplicantMatch } from '~/components/match_summary'
import StatusBadge from '~/components/status_badge'
import { ApplicantPreferences } from '~/components/work_preferences'
import InterviewCard, { InterviewTranscript, type Interviews } from '~/components/interview_card'
import { ReferralNote, type TeamReferral } from '~/components/referrals'
import InvitationNote, { type Invitation } from '~/components/invitation_note'
import CaseCard, { type CaseState } from '~/components/case_card'
import ExerciseCard, { type ExerciseState } from '~/components/exercise_card'
import ScorecardCard, { type Scorecard } from '~/components/scorecard'
import GeneralInterviews, { type TeamGeneralInterview } from '~/components/general_interviews_team'
import VideoAnswers, { type VideoAnswersProps } from '~/components/video_answers'
import { ApplicantProjects, type ApplicantProject } from '~/components/project_places'
import { OffersCard, type TeamOffers } from '~/components/offer'
import TalkCard, { type ApplicantTalk } from '~/components/talk_card'
import { SourceLine } from '~/components/embedded_jobs'
import KeptRecordings, { type KeptRecording } from '~/components/kept_recordings'
import InterviewFormsCard, { type FormsStanding } from '~/components/interview_forms'
import { EngagementNote, type EngagementNoteData } from '~/components/work'
import type { ApplicationSource } from '@domain/embedded_jobs'
import { LookAgainAnswer, LookAgainCard, type TeamLookAgain } from '~/components/look_again'
import { RejectApplicant, ToldApplicant, type TeamRejections } from '~/components/rejection'
import { Interviewers, type Givable } from '~/components/team'
import { STAGE_LABELS } from '@domain/pipeline'
import type { SharedPreferences } from '@domain/availability'
import type { SalaryPeriod } from '@domain/job_options'
import { badgeMonth, type IdentityBadge } from '@domain/identity'
import type { Match } from '@domain/matching'

type Status = keyof typeof STAGE_LABELS

export type ApplicationDetail = {
  id: number
  status: Status
  name: string
  email: string | null
  phone: string | null
  headline: string | null
  coverLetter: string | null
  preferences: SharedPreferences | null
  createdAt: string
  source: ApplicationSource | null
  withdrawnAt: string | null
  anonymised: boolean
  cv: { name: string; url: string } | null
  profile: ProfileCopyData | null
  match: Match
  answers: Array<{ prompt: string; answer: string }>
  identity: IdentityBadge | null
  moves: Status[]
  history: Array<{ id: number; from: Status | null; to: Status; by: string; at: string }>
  notes: Array<{ id: number; body: string; author: string; mine: boolean; at: string }>
  rating: {
    average: number | null
    count: number
    split: boolean
    mine: number | null
    byMember: Array<{ name: string; score: number }>
  }
}

export function Stars(props: { applicationId: number; value: number | null }) {
  return (
    <div className="flex gap-1" role="group" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((score) => (
        <button
          key={score}
          type="button"
          aria-label={`${score} of 5`}
          aria-pressed={props.value === score}
          className={cx(
            'text-2xl leading-none',
            props.value !== null && score <= props.value ? 'text-amber-500' : 'text-slate-300'
          )}
          onClick={() =>
            router.post(
              `/employer/applications/${props.applicationId}/rating`,
              { score },
              { preserveScroll: true }
            )
          }
        >
          ★
        </button>
      ))}
    </div>
  )
}

type Note = { id: number; body: string; at: string; author?: string; mine?: boolean }

export function Notes(props: {
  application: { id: number; notes: Note[] }
  title?: string
  hint?: string
}) {
  const form = useForm({ body: '' })
  const { application } = props

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/applications/${application.id}/notes`, {
      preserveScroll: true,
      onSuccess: () => form.reset(),
    })
  }

  return (
    <Card>
      <h2 className="mb-1 font-semibold">{props.title ?? 'Team notes'}</h2>
      <p className="mb-3 text-xs text-slate-500">{props.hint ?? 'Only your company sees these.'}</p>
      <form onSubmit={submit} className="space-y-2">
        <TextArea
          name="body"
          rows={3}
          placeholder="What did you think?"
          value={form.data.body}
          onChange={(e) => form.setData('body', e.target.value)}
        />
        {form.errors.body ? <p className="text-sm text-red-700">{form.errors.body}</p> : null}
        <Button variant="secondary" disabled={form.processing || !form.data.body.trim()}>
          Add note
        </Button>
      </form>
      <ul className="mt-4 space-y-3">
        {application.notes.map((note) => (
          <li key={note.id} className="rounded-md bg-slate-50 p-3 text-sm">
            <p className="whitespace-pre-line">{note.body}</p>
            <p className="mt-1 text-xs text-slate-500">
              {note.author ? `${note.author}, ` : ''}
              {new Date(note.at).toLocaleString()}
              {note.mine ? (
                <button
                  type="button"
                  className="ml-2 text-red-700 hover:underline"
                  onClick={() => {
                    if (confirm('Delete this note?')) {
                      router.delete(`/employer/applications/${application.id}/notes/${note.id}`, {
                        preserveScroll: true,
                      })
                    }
                  }}
                >
                  Delete
                </button>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

type Props = {
  application: ApplicationDetail
  job: { id: number; title: string; salaryPeriod: SalaryPeriod | null; asksIdentity: boolean }
  interviews: Interviews
  scorecard: Scorecard | null
  lookAgain: TeamLookAgain
  recordings: KeptRecording[]
  invitation: Invitation | null
  exercise: ExerciseState
  writtenCase: CaseState
  generalInterviews: TeamGeneralInterview[]
  videoAnswers: VideoAnswersProps
  referral: TeamReferral | null
  projects: ApplicantProject[]
  offers: TeamOffers
  talk: ApplicantTalk
  work: EngagementNoteData
  interviewForms: FormsStanding
  rejections: TeamRejections
  interviewers: Givable[]
}

export default function ApplicantShow(props: Props) {
  const { application, job, interviews, scorecard, invitation, exercise } = props
  const moves = application.moves.filter((stage) => stage !== 'rejected')
  return (
    <AppLayout title={`${application.name}: ${job.title}`} wide>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{application.name}</h1>
        <StatusBadge status={application.status} label={STAGE_LABELS[application.status]} />
      </div>

      {application.anonymised ? (
        <div className="mb-4">
          <Alert kind="info">
            The candidate deleted their account. Their details and documents were removed.
          </Alert>
        </div>
      ) : application.withdrawnAt ? (
        <div className="mb-4">
          <Alert kind="info">
            The candidate withdrew this application on{' '}
            {new Date(application.withdrawnAt).toLocaleDateString()}.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-6 md:col-span-2">
          <Card>
            <h2 className="mb-2 font-semibold">Cover letter</h2>
            {application.coverLetter ? (
              <p className="text-sm whitespace-pre-line text-slate-800">
                {application.coverLetter}
              </p>
            ) : (
              <p className="text-sm text-slate-500">No cover letter.</p>
            )}
          </Card>
          {application.answers.length > 0 ? (
            <Card>
              <h2 className="mb-3 font-semibold">Screening answers</h2>
              <dl className="space-y-3 text-sm">
                {application.answers.map((answer) => (
                  <div key={answer.prompt}>
                    <dt className="font-medium text-slate-700">{answer.prompt}</dt>
                    <dd className="whitespace-pre-line text-slate-800">
                      {answer.answer === 'yes'
                        ? 'Yes'
                        : answer.answer === 'no'
                          ? 'No'
                          : answer.answer}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>
          ) : null}
          {application.profile ? (
            <Card>
              <h2 className="mb-1 font-semibold">Profile</h2>
              <p className="mb-3 text-xs text-slate-500">As it was when they applied.</p>
              <ProfileCopy profile={application.profile} />
            </Card>
          ) : null}
          <VideoAnswers
            application={application}
            jobId={job.id}
            videoAnswers={props.videoAnswers}
          />
          <LookAgainCard
            applicationId={application.id}
            name={application.name}
            lookAgain={props.lookAgain}
          />
          <ScorecardCard applicationId={application.id} scorecard={scorecard} />
          <InterviewTranscript interview={interviews.interview} />
          <LookAgainAnswer
            applicationId={application.id}
            name={application.name}
            lookAgain={props.lookAgain}
          />
          <GeneralInterviews applicationId={application.id} interviews={props.generalInterviews} />
          <KeptRecordings
            recordings={props.recordings}
            note="The candidate agreed that your company can listen to these. The written answer is the one that counts."
          />
          <Notes application={application} />
        </div>

        <aside className="space-y-6">
          <Card>
            <dl className="space-y-2 text-sm">
              {application.headline ? (
                <div>
                  <dt className="text-slate-500">Headline</dt>
                  <dd>{application.headline}</dd>
                </div>
              ) : null}
              {application.email ? (
                <div>
                  <dt className="text-slate-500">Email</dt>
                  <dd>
                    <a href={`mailto:${application.email}`} className="text-brand-700 underline">
                      {application.email}
                    </a>
                  </dd>
                </div>
              ) : null}
              {application.phone ? (
                <div>
                  <dt className="text-slate-500">Phone</dt>
                  <dd>{application.phone}</dd>
                </div>
              ) : null}
              {application.identity ? (
                <div>
                  <dt className="text-slate-500">Identity</dt>
                  <dd>
                    <span className="font-medium text-green-800">Identity verified</span> in{' '}
                    {badgeMonth(application.identity)}
                    {application.identity.name === 'differs' ? (
                      <span className="block text-slate-600">
                        The name on the document is not the same as on this application. That is
                        common, for example after a marriage or with another spelling; ask if it
                        matters to you.
                      </span>
                    ) : null}
                  </dd>
                </div>
              ) : job.asksIdentity && !application.anonymised ? (
                <div>
                  <dt className="text-slate-500">Identity</dt>
                  <dd>Not verified so far. This is optional for candidates.</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-slate-500">Applied</dt>
                <dd>{new Date(application.createdAt).toLocaleString()}</dd>
              </div>
              <SourceLine source={application.source} />
              {application.cv ? (
                <div>
                  <dt className="text-slate-500">CV</dt>
                  <dd>
                    <a href={application.cv.url} className="text-brand-700 underline">
                      {application.cv.name}
                    </a>
                  </dd>
                </div>
              ) : null}
            </dl>
          </Card>
          <Card>
            <h2 className="mb-2 font-semibold">Rating</h2>
            <Stars applicationId={application.id} value={application.rating.mine} />
            <p className="mt-2 text-sm text-slate-600">
              {application.rating.count === 0
                ? 'Nobody has rated yet.'
                : `Team average ${application.rating.average} from ${application.rating.count}`}
            </p>
            {application.rating.split ? (
              <p className="mt-1 text-sm text-amber-700">The team disagrees; worth a chat.</p>
            ) : null}
            {application.rating.byMember.length > 1 ? (
              <ul className="mt-2 text-xs text-slate-500">
                {application.rating.byMember.map((r) => (
                  <li key={r.name}>
                    {r.name}: {r.score}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
          {moves.length > 0 ? (
            <Card>
              <h2 className="mb-3 font-semibold">Move to</h2>
              <div className="flex flex-wrap gap-2">
                {moves.map((stage) => (
                  <Button
                    key={stage}
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      router.post(
                        `/employer/applications/${application.id}/status`,
                        { status: stage },
                        { preserveScroll: true }
                      )
                    }
                  >
                    {STAGE_LABELS[stage]}
                  </Button>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Interview, offer and hired send the candidate an email.
              </p>
            </Card>
          ) : null}
          <RejectApplicant application={application} rejections={props.rejections} />
          <ToldApplicant name={application.name} told={props.rejections.told} />
          <OffersCard applicationId={application.id} offers={props.offers} />
          {application.anonymised ? null : (
            <Card>
              <ApplicantMatch match={application.match} />
            </Card>
          )}
          <EngagementNote side="company" applicationId={application.id} work={props.work} />
          <InvitationNote invitation={invitation} />
          <ReferralNote referral={props.referral} invited={invitation !== null} />
          <ApplicantProjects projects={props.projects} />
          <TalkCard applicationId={application.id} talk={props.talk} />
          <InterviewFormsCard
            applicationId={application.id}
            jobId={job.id}
            forms={props.interviewForms}
          />
          <Interviewers applicationId={application.id} interviewers={props.interviewers} />
          <InterviewCard
            applicationId={application.id}
            jobId={job.id}
            name={application.name}
            interviews={interviews}
          />
          <ExerciseCard
            applicationId={application.id}
            jobId={job.id}
            name={application.name}
            exercise={exercise}
          />
          <CaseCard
            applicationId={application.id}
            jobId={job.id}
            name={application.name}
            state={props.writtenCase}
          />
          {application.anonymised ? null : (
            <ApplicantPreferences
              preferences={application.preferences}
              salaryPeriod={job.salaryPeriod}
            />
          )}
          <Card>
            <h2 className="mb-3 font-semibold">History</h2>
            <ol className="space-y-2 text-sm">
              {application.history.map((change) => (
                <li key={change.id}>
                  <span className="font-medium">{STAGE_LABELS[change.to]}</span>
                  <span className="block text-xs text-slate-500">
                    {change.by}, {new Date(change.at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </aside>
      </div>
    </AppLayout>
  )
}
