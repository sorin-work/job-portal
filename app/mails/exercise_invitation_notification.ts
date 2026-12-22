import type { DateTime } from 'luxon'
import CodingAttempt from '#models/coding_attempt'
import CodingExercise from '#models/coding_exercise'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export default class ExerciseInvitationNotification extends QueuedMail {
  readonly queueName = 'exercise_invitation'
  subject: string

  constructor(
    private to: string,
    private details: {
      name: string
      job: string
      company: string
      minutes: number
      until: DateTime
      /** Started before and can now be continued. */
      started: boolean
      attemptId: number
    }
  ) {
    super()
    this.subject = details.started
      ? `You can continue your coding exercise for ${details.job}`
      : `${details.company} sent you a coding exercise for ${details.job}`
  }

  toQueue() {
    return { attemptId: this.details.attemptId }
  }

  static async fromQueue({ attemptId }: { attemptId: number }) {
    const attempt = await CodingAttempt.query()
      .where('id', attemptId)
      .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
      .first()
    if (!attempt?.application.candidateEmail) return null
    // Declined or handed in since: then nobody has to be asked any more.
    if (attempt.status !== 'invited' && attempt.status !== 'active') return null
    const { application } = attempt
    const exercise = attempt.exercise ?? (await CodingExercise.findBy('jobId', application.jobId))
    if (!exercise) return null
    return new ExerciseInvitationNotification(application.candidateEmail!, {
      name: application.candidateName,
      job: application.job.title,
      company: application.job.company.name,
      minutes: exercise.minutes,
      until: attempt.expiresAt,
      started: attempt.startedAt !== null,
      attemptId,
    })
  }

  prepare() {
    const { until, attemptId, ...details } = this.details
    const data = {
      ...details,
      until: until.toFormat('d LLLL yyyy'),
      url: absoluteUrl(`/exercises/${attemptId}`),
    }
    this.message
      .to(this.to)
      .htmlView('emails/exercise_invitation', data)
      .textView('emails/exercise_invitation_text', data)
  }
}
