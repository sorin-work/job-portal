import type Application from '#models/application'
import VideoQuestionSet from '#models/video_question_set'
import VideoRequest from '#models/video_request'
import { isActive } from '#domain/pipeline'
import { VIDEO_INVITATION_DAYS, longestVideo } from '#domain/video_answer'
import { mediaUrl } from '#services/media_links'
import {
  answerTo,
  findForApplication,
  hasAgreed,
  hasVideo,
  mayAskAgain,
  stateOf,
} from '#services/video_answer_service'

/** Question by question. `video` and `text` are both null for a recording that is gone. */
function questionsOf(request: VideoRequest) {
  return request.questions.map(({ prompt, seconds }, position) => {
    const answer = answerTo(request, position)
    return {
      prompt,
      limit: seconds,
      longest: longestVideo(seconds),
      answer: answer && {
        id: answer.id,
        text: answer.body,
        video: hasVideo(request, answer)
          ? { url: mediaUrl('video', answer.id), seconds: answer.seconds ?? 0 }
          : null,
      },
    }
  })
}

export function videoRequestForCandidate(request: VideoRequest) {
  const { application } = request
  return {
    id: request.id,
    applicationId: application.id,
    state: stateOf(request),
    agreed: hasAgreed(request),
    expiresAt: request.expiresAt.toISO(),
    sentAt: request.sentAt?.toISO() ?? null,
    deleteVideosAt: request.deleteVideosAt?.toISO() ?? null,
    job: { title: application.job.title, company: application.job.company.name },
    introduction: request.introduction,
    questions: questionsOf(request),
  }
}

/** Which of these applications have questions waiting for the candidate. */
export async function waitingVideoRequests(applicationIds: number[]) {
  if (applicationIds.length === 0) return new Map<number, number>()
  const rows = await VideoRequest.query()
    .whereIn('application_id', applicationIds)
    .whereNull('sent_at')
    .where('expires_at', '>', new Date())
  return new Map(rows.map((row) => [row.applicationId, row.id]))
}

/** A line about it for the candidate's application page. */
export async function videoLinkForCandidate(application: Application) {
  const request = await findForApplication(application.id)
  if (!request) return null
  return { id: request.id, state: stateOf(request), expiresAt: request.expiresAt.toISO() }
}

/**
 * What the team sees on the application. Before the answers are sent only
 * that the applicant was asked: not whether something is recorded, and not
 * how often. A recording that was deleted is gone without a word about why.
 */
export async function videoAnswersForEmployer(application: Application) {
  const request = await findForApplication(application.id)
  const active = isActive(application.status) && application.candidateId !== null
  const hasQuestions = (await VideoQuestionSet.findBy('jobId', application.jobId)) !== null
  return {
    hasQuestions,
    active,
    canAsk: hasQuestions && active && (!request || mayAskAgain(request)),
    request: request && {
      // Not updated_at, which moves while the candidate records.
      askedAt: request.expiresAt.minus({ days: VIDEO_INVITATION_DAYS }).toISO(),
      expiresAt: request.expiresAt.toISO(),
      expired: mayAskAgain(request),
      sentAt: request.sentAt?.toISO() ?? null,
      deleteVideosAt: request.deleteVideosAt?.toISO() ?? null,
      questions: request.sentAt ? questionsOf(request) : null,
    },
  }
}
