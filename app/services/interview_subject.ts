import type Interview from '#models/interview'
import type Job from '#models/job'
import GeneralInterviewGuide from '#models/general_interview_guide'
import InterviewGuide from '#models/interview_guide'
import { generalBrief } from '#domain/general_interview'
import type { InterviewGuideCopy } from '#domain/interview'
import { isActive } from '#domain/pipeline'

/**
 * The one place that knows the two kinds of interviews apart: for one
 * application, or a general one that the candidate shows to whom they like.
 * The turns, the clock and the scoring ask here and are the same for both.
 */
export type InterviewSubject = {
  /** What the model that asks is told it is about. */
  job: { title: string; description: string }
  /** False when the application is closed. */
  open: boolean
  /** The company is suspended or the advert hidden. */
  onHold: boolean
}

export function subjectOf(interview: Interview): InterviewSubject {
  if (interview.field) return { job: generalBrief(interview.field), open: true, onHold: false }
  const { application } = interview
  return {
    job: application.job,
    open: isActive(application.status) && application.candidateId !== null,
    onHold: isOnHold(application.job),
  }
}

/** Needs the company of the advert loaded. */
export function isOnHold(job: Job) {
  return job.hiddenAt !== null || job.company.suspendedAt !== null
}

/** The guide an interview that has not started would start with. */
export async function currentGuide(interview: Interview): Promise<{
  enabled: boolean
  copy: InterviewGuideCopy
  version: number | null
} | null> {
  const guide = interview.field
    ? await GeneralInterviewGuide.current(interview.field)
    : await InterviewGuide.findBy('jobId', interview.application.jobId)
  if (!guide) return null
  return {
    enabled: guide.enabled,
    copy: guide.copy(),
    version: guide instanceof GeneralInterviewGuide ? guide.version : null,
  }
}
