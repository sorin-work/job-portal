import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type Application from '#models/application'
import Interview from '#models/interview'
import InterviewGuide from '#models/interview_guide'
import InterviewUpdateNotification from '#mails/interview_update_notification'
import PersonAnswerNotification from '#mails/person_answer_notification'
import { PERSON_REMINDER_DAYS, type PersonAnswer } from '#domain/adjustments'
import { INVITATION_DAYS } from '#domain/interview'
import { isActive } from '#domain/pipeline'
import { mailAddressesOf } from '#services/company_people'
import { isOnHold } from '#services/interview_subject'
import { InterviewRefused, change, findForApplication } from '#services/interview_service'
import { llmBlock } from '#services/llm/index'
import { personStateOf, type PersonState } from '#services/person_state'

/**
 * What becomes of "I would rather talk to a person". The company answers with
 * times for a talk (talk_service.ts), says that it is in touch already, or
 * that it has to be the interview. It is told what the applicant would
 * rather do and nothing about why.
 */

/** Whether they can still change their mind and take the interview after all. */
export function canTakeBack(interview: Interview, { answer }: PersonState) {
  // Not in the middle of it: the clock stopped at a question they have read.
  return interview.status === 'person' && interview.startedAt === null && answer === null
}

/** The invitation did not run while the request was waiting. */
function endAfterWaiting({ expiresAt, personRequestedAt }: Interview) {
  const waited = DateTime.now().diff(personRequestedAt!).milliseconds
  return expiresAt.plus({ milliseconds: Math.max(0, waited) })
}

/** The candidate takes the interview after all. False when it is too late for that. */
export async function takeBack(interview: Interview): Promise<boolean> {
  if (!canTakeBack(interview, await personStateOf(interview))) return false
  const changed = await change(interview.id, (row) => {
    if (!canTakeBack(row, { answer: row.personAnswer, talkId: null })) return false
    row.status = 'invited'
    row.expiresAt = endAfterWaiting(row)
    row.personRequestedAt = null
    row.personRemindedAt = null
    return true
  })
  return !!changed
}

/**
 * The answer of the team, unless it offers a talk. With `interview` the
 * applicant can take it after all, or go on with a new clock when they had
 * started. Whoever calls this has checked the company.
 */
export async function answerPerson(application: Application, answer: PersonAnswer) {
  await application.load('job', (q) => q.preload('company'))
  const { job } = application
  if (!isActive(application.status) || !application.candidateId || !application.candidateEmail) {
    throw new InterviewRefused('This application is closed, so there is nobody to answer.')
  }
  const interview = await findForApplication(application.id)
  if (interview?.status !== 'person') {
    throw new InterviewRefused('Nobody is waiting for an answer to this any more.')
  }
  if (answer === 'interview') {
    const guide = await InterviewGuide.findBy('jobId', job.id)
    // Whoever had started goes on with their own copy of the guide.
    const enabled = interview.guide !== null || !!guide?.enabled
    const model = await llmBlock('interview', { companyId: job.companyId })
    if (!enabled || isOnHold(job) || model === 'unavailable') {
      throw new InterviewRefused(
        'The interview cannot be taken at the moment: it is switched off or on hold, or no AI model is set up.'
      )
    }
  }

  const changed = await change(interview.id, (row) => {
    // "In touch" can still turn into the interview, when both agree on it.
    if (row.status !== 'person' || row.personAnswer === answer) return null
    row.personAnswer = answer
    row.personAnsweredAt = DateTime.now()
    if (answer === 'interview') {
      row.expiresAt = DateTime.max(
        endAfterWaiting(row),
        DateTime.now().plus({ days: INVITATION_DAYS })
      )
      row.status = row.startedAt ? 'active' : 'invited'
      row.secondsUsed = 0
      row.turnsTried = 0
      row.badVerdicts = 0
    }
    return row
  })
  if (!changed) throw new InterviewRefused('This was answered already.')
  await mail.sendLater(
    new PersonAnswerNotification(application.candidateEmail, {
      userId: application.candidateId,
      name: application.candidateName,
      job: job.title,
      company: job.company.name,
      answer,
      until: changed.expiresAt,
      interviewId: interview.id,
    })
  )
}

/**
 * For the scheduler: a reminder to the team, once per request that nobody has
 * answered. Not while nobody could act on it.
 */
export async function remindOfPersonRequests(): Promise<number> {
  const due = await Interview.query()
    .where('status', 'person')
    .whereNull('person_answer')
    .whereNull('person_reminded_at')
    .where(
      'person_requested_at',
      '<=',
      DateTime.now().minus({ days: PERSON_REMINDER_DAYS }).toJSDate()
    )
    .whereHas('application', (q) => q.whereNotNull('candidate_id'))
    .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
    .orderBy('id')
  let reminded = 0
  for (const interview of due) {
    const { application } = interview
    if (!isActive(application.status) || isOnHold(application.job)) continue
    try {
      const { answer } = await personStateOf(interview)
      if (answer) continue
      const mine = await change(interview.id, (row) => {
        // Another scheduler, or an answer in the meantime.
        if (row.status !== 'person' || row.personAnswer || row.personRemindedAt) return false
        row.personRemindedAt = DateTime.now()
        return true
      })
      if (!mine) continue
      const team = await mailAddressesOf(application.job.companyId, 'interviews')
      if (!team.length) continue
      await mail.sendLater(
        new InterviewUpdateNotification(
          team,
          application.job.title,
          application.id,
          'person_reminder'
        )
      )
      reminded += 1
    } catch (error) {
      logger.error({ err: error, interview: interview.id }, 'could not remind of a request')
    }
  }
  return reminded
}
