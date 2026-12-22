import { InterviewTranscript, type InterviewTopicAnswers } from '~/components/interview_card'
import ScorecardCard, { type Scorecard } from '~/components/scorecard'
import { Card } from '~/components/ui'
import { INTERVIEW_ENDS, type InterviewEnd } from '@domain/interview'

export type TeamGeneralInterview = {
  id: number
  label: string
  finishedAt: string
  valid: boolean
  endReason: InterviewEnd
  minutesUsed: number
  minutes: number
  model: string | null
  topics: InterviewTopicAnswers[]
  records: boolean
  scorecard: Scorecard | null
}

/**
 * The general interviews a candidate attached to this application, on the
 * page of the team. The scores and the transcript look like those of the
 * company's own interview.
 */
export default function GeneralInterviews(props: {
  applicationId: number
  interviews: TeamGeneralInterview[]
}) {
  return props.interviews.map((interview) => (
    <section key={interview.id} className="space-y-6" aria-label={`Interview: ${interview.label}`}>
      <Card>
        <h2 className="mb-1 font-semibold">General interview: {interview.label}</h2>
        <p className="text-sm text-slate-700">
          The candidate took this written interview about the field, not about your advert, and
          attached it to this application. Finished on{' '}
          {new Date(interview.finishedAt).toLocaleDateString()}.{' '}
          {INTERVIEW_ENDS[interview.endReason]}
          {interview.valid
            ? ''
            : ' That is a while ago, so it cannot be attached to new applications any more.'}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {interview.minutesUsed} of {interview.minutes} minutes
          {interview.model ? `, asked by ${interview.model}` : ''}. Only your company sees what you
          correct below. The candidate can take the interview off this application.
        </p>
      </Card>
      <ScorecardCard
        applicationId={props.applicationId}
        scorecard={interview.scorecard}
        general={{ interviewId: interview.id, label: interview.label }}
      />
      <InterviewTranscript interview={interview} title={`Answers: ${interview.label}`} shared />
    </section>
  ))
}
