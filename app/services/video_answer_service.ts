import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import CompanyMember from '#models/company_member'
import User from '#models/user'
import VideoAnswer from '#models/video_answer'
import VideoQuestionSet from '#models/video_question_set'
import VideoRequest from '#models/video_request'
import VideoAnswersSentNotification from '#mails/video_answers_sent_notification'
import VideoInvitationNotification from '#mails/video_invitation_notification'
import { isActive } from '#domain/pipeline'
import {
  VIDEO_BYTES_MAX,
  VIDEO_CONTENT_TYPES,
  VIDEO_INVITATION_DAYS,
  VIDEO_KEEP_DAYS,
  VIDEO_REFUSALS,
  VIDEO_TAKES_PER_QUESTION,
  VIDEO_TERMS,
  VIDEO_UPLOAD_HOURS,
  partLength,
  unanswered,
  videoContainer,
  videoProblem,
  videoRequestState,
} from '#domain/video_answer'
import { deleteUnknownMedia, inspectStored, storeMediaPart } from '#services/media_storage'
import { deleteFiles } from '#services/recording_service'

/**
 * Questions of a company, answered on video or in writing. The team asks an
 * applicant, who records, looks at it, does it again, and sends everything
 * at once. Until then nobody else sees any of it.
 *
 * Every change happens under the lock of the request's row, and files are
 * deleted once that is committed.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class VideoRefused extends Error {}

const GONE = 'This recording is not here any more. Please reload the page.'

/* ---------------------------------------------------------------- loading */

function withEverything(trx?: TransactionClientContract) {
  return VideoRequest.query(trx ? { client: trx } : undefined)
    .preload('answers')
    .preload('application', (q) => q.preload('job', (job) => job.preload('company')))
}

/** The questions for this candidate. 404 for everyone else's. */
export async function findForCandidate(userId: number, id: unknown): Promise<VideoRequest> {
  return withEverything()
    .where('id', Number(id) || 0)
    .whereHas('application', (q) => q.where('candidate_id', userId))
    .firstOrFail()
}

/** Those of an application. Whoever calls this has checked the company. */
export async function findForApplication(applicationId: number): Promise<VideoRequest | null> {
  return withEverything().where('application_id', applicationId).first()
}

export function stateOf(request: VideoRequest) {
  const { application } = request
  return videoRequestState(
    {
      sent: request.sentAt !== null,
      applicationActive: isActive(application.status) && application.candidateId !== null,
      onHold: isOnHold(application),
      expiresAt: request.expiresAt.toJSDate(),
    },
    new Date()
  )
}

function isOnHold({ job }: Application) {
  return job.hiddenAt !== null || job.company.suspendedAt !== null
}

/** Whether the candidate has agreed to what the page says today. */
export function hasAgreed(request: VideoRequest) {
  return request.termsVersion === VIDEO_TERMS
}

/** The answer to a question; a recording on its way is none yet. */
export function answerTo(request: VideoRequest, position: number): VideoAnswer | null {
  return (
    request.answers.find((item) => item.position === position && item.finishedAt !== null) ?? null
  )
}

/** Whether a recording can be played. The day it was promised to go counts, not the clean-up. */
export function hasVideo(request: VideoRequest, answer: VideoAnswer) {
  const until = request.deleteVideosAt
  return (
    answer.fileKey !== null && answer.finishedAt !== null && !(until && until <= DateTime.now())
  )
}

/* --------------------------------------------------------------- changing */

/** The keys of files that are deleted once the change is committed. */
type Bin = string[]

async function drop(answer: VideoAnswer, bin: Bin) {
  if (answer.fileKey) bin.push(answer.fileKey)
  await answer.delete()
}

/** Of a sent answer the row stays, so that the team is told that it is gone. */
async function takeBack(answer: VideoAnswer, bin: Bin) {
  if (!answer.fileKey) return false
  bin.push(answer.fileKey)
  answer.fileKey = null
  await answer.save()
  return true
}

/**
 * Every change of a request and its answers goes through here. Undefined when
 * the request is gone, because the account was deleted.
 */
async function change<Result>(
  id: number,
  work: (request: VideoRequest, bin: Bin, trx: TransactionClientContract) => Promise<Result>
): Promise<Result | undefined> {
  const bin: Bin = []
  const result = await db.transaction(async (trx) => {
    const request = await withEverything(trx).where('id', id).forUpdate().first()
    if (!request) return undefined
    const value = await work(request, bin, trx)
    await request.save()
    return value
  })
  await deleteFiles(bin)
  return result
}

function refuseUnlessOpen(request: VideoRequest) {
  const state = stateOf(request)
  if (state !== 'open') throw new VideoRefused(VIDEO_REFUSALS[state])
}

/* ----------------------------------------------------------- the questions */

/** For a copy of an advert, which starts with the same questions. */
export async function copyVideoQuestions(
  fromJobId: number,
  toJobId: number,
  trx: TransactionClientContract
) {
  const set = await VideoQuestionSet.query({ client: trx }).where('job_id', fromJobId).first()
  if (!set) return
  const { introduction, questions } = set
  await VideoQuestionSet.create({ jobId: toJobId, introduction, questions }, { client: trx })
}

/* ------------------------------------------------------------ inviting */

/** Nothing was sent in time. Someone who has answered is not asked twice. */
export function mayAskAgain(request: VideoRequest) {
  return request.sentAt === null && request.expiresAt <= DateTime.now()
}

/**
 * Asks an applicant to answer the questions of the advert as they are now.
 * Always a click by a person: nobody is filmed only to be filtered out.
 * Does not move the application.
 */
export async function askForVideo(application: Application, invitedBy: User) {
  const set = await VideoQuestionSet.findBy('jobId', application.jobId)
  if (!set) throw new VideoRefused('Write the questions for this advert first.')
  const expiresAt = DateTime.now().plus({ days: VIDEO_INVITATION_DAYS })
  const bin: Bin = []

  const { request, current, again } = await db.transaction(async (trx) => {
    // Two people of the team can click at once, and the account can be on
    // its way out.
    const row = await Application.query({ client: trx })
      .where('id', application.id)
      .forUpdate()
      .preload('job', (q) => q.preload('company'))
      .firstOrFail()
    if (!isActive(row.status) || !row.candidateId || !row.candidateEmail) {
      throw new VideoRefused('This application is closed, so there is nobody to ask.')
    }
    if (isOnHold(row)) {
      throw new VideoRefused(
        'Nobody can be asked while the advert is hidden or the company is suspended.'
      )
    }
    const asked = {
      invitedById: invitedBy.id,
      introduction: set.introduction,
      questions: set.questions,
      expiresAt,
    }
    const existing = await VideoRequest.query({ client: trx })
      .where('application_id', row.id)
      .forUpdate()
      .preload('answers')
      .first()
    if (!existing) {
      const created = await VideoRequest.create(
        { applicationId: row.id, ...asked },
        { client: trx }
      )
      return { request: created, current: row, again: false }
    }
    if (!mayAskAgain(existing)) throw new VideoRefused('This applicant was asked already.')
    // The questions may be others now, so nothing old can answer them.
    for (const answer of existing.answers) await drop(answer, bin)
    existing.merge({ ...asked, takes: 0, termsVersion: null, agreedAt: null })
    await existing.save()
    return { request: existing, current: row, again: true }
  })
  await deleteFiles(bin)

  await mail.sendLater(
    new VideoInvitationNotification(current.candidateEmail!, {
      name: current.candidateName,
      job: current.job.title,
      company: current.job.company.name,
      questions: request.questions.length,
      until: expiresAt,
      requestId: request.id,
    })
  )
  return { request, again }
}

/* ------------------------------------------------- what the candidate does */

/** The consent, to the version of the explanation that was on the page. */
export async function agree(request: VideoRequest, termsVersion: unknown) {
  if (termsVersion !== VIDEO_TERMS) {
    throw new VideoRefused('The explanation has changed. Please read it again.')
  }
  await change(request.id, async (row) => {
    refuseUnlessOpen(row)
    if (hasAgreed(row)) return
    row.merge({ termsVersion: VIDEO_TERMS, agreedAt: DateTime.now() })
  })
}

/** An answer in writing. It takes the place of a recording for the same question. */
export async function writeAnswer(request: VideoRequest, position: number, body: string) {
  await change(request.id, async (row, bin, trx) => {
    refuseUnlessOpen(row)
    if (!row.questions[position]) throw new VideoRefused('There is no such question.')
    for (const answer of row.answers) if (answer.position === position) await drop(answer, bin)
    await VideoAnswer.create(
      { videoRequestId: row.id, position, body, received: 0, finishedAt: DateTime.now() },
      { client: trx }
    )
  })
}

/**
 * Makes room for a recording. An earlier upload for the question that did not
 * get through is given up; an answer that is there stays until this one is.
 */
export async function startUpload(request: VideoRequest, position: number, size: number) {
  if (size > VIDEO_BYTES_MAX) {
    throw new VideoRefused('This recording is too large. Please make a shorter one.')
  }
  const started = await change(request.id, async (row, bin, trx) => {
    refuseUnlessOpen(row)
    if (!hasAgreed(row)) throw new VideoRefused('Please read and agree first.')
    if (!row.questions[position]) throw new VideoRefused('There is no such question.')
    if (row.takes >= row.questions.length * VIDEO_TAKES_PER_QUESTION) {
      throw new VideoRefused(
        'That was a lot of recordings. Please keep the last one, or answer in writing.'
      )
    }
    row.takes += 1
    for (const answer of row.answers) {
      if (answer.position === position && !answer.finishedAt) await drop(answer, bin)
    }
    return VideoAnswer.create(
      { videoRequestId: row.id, position, size, received: 0 },
      { client: trx }
    )
  })
  if (!started) throw new VideoRefused(GONE)
  return started
}

/**
 * Stores the part that starts at `at` and says how much is there now. A part
 * that came before, or too early, changes nothing; the page goes on from the
 * number it gets. `stored` is false then.
 */
export async function addPart(
  request: VideoRequest,
  uploadId: number,
  at: number,
  bytes: Uint8Array
) {
  const result = await change(request.id, async (row, bin) => {
    refuseUnlessOpen(row)
    const upload = row.answers.find((item) => item.id === uploadId)
    if (!upload || upload.size === null) return null
    if (upload.finishedAt || at !== upload.received) {
      return { stored: false, received: upload.received }
    }
    if (bytes.length === 0 || bytes.length !== partLength(upload.size, upload.received)) {
      throw new VideoRefused('A part of the recording has the wrong size.')
    }
    if (upload.fileKey) await storeMediaPart({ key: upload.fileKey, at }, bytes)
    else {
      const container = videoContainer(bytes)
      if (!container) {
        await drop(upload, bin)
        return { stored: false, received: 0, problem: videoProblem(null, 0)! }
      }
      upload.container = container
      upload.fileKey = await storeMediaPart({ folder: 'videos', container }, bytes)
    }
    upload.received += bytes.length
    await upload.save()
    return { stored: true, received: upload.received }
  })
  if (!result) throw new VideoRefused(GONE)
  if ('problem' in result) throw new VideoRefused(result.problem!)
  return result
}

/**
 * All parts are there: looks at what is in the file and makes it the answer.
 * Safe to repeat, because the page may not have heard that it worked.
 */
export async function finishUpload(request: VideoRequest, uploadId: number) {
  const upload = request.answers.find((item) => item.id === uploadId)
  if (!upload || upload.size === null) throw new VideoRefused(GONE)
  if (upload.finishedAt) return
  refuseUnlessOpen(request)
  if (!upload.fileKey || upload.received !== upload.size) {
    throw new VideoRefused('Not all of the recording has arrived yet.')
  }

  // Without the lock, because this reads all of it. A complete file does not
  // change any more; at most it is gone.
  const facts = await inspectStored(upload.fileKey)
  const limit = request.questions[upload.position].seconds
  const problem = videoProblem(facts, limit)
  const done = await change(request.id, async (row, bin) => {
    const same = row.answers.find((item) => item.id === uploadId)
    if (!same) return false
    if (same.finishedAt) return true
    if (problem) {
      await drop(same, bin)
      return true
    }
    refuseUnlessOpen(row)
    const before = answerTo(row, same.position)
    if (before) await drop(before, bin)
    same.merge({
      finishedAt: DateTime.now(),
      container: facts!.container as VideoAnswer['container'],
      seconds: Math.ceil(facts!.seconds),
    })
    await same.save()
    return true
  })
  if (!done) throw new VideoRefused(GONE)
  if (problem) throw new VideoRefused(problem)
}

/**
 * The candidate wants an answer gone, whatever state the request is in. Before
 * sending there is nothing left of it. Afterwards only a recording can be
 * taken back, and the team sees that there is none any more. False when there
 * is no such answer.
 */
export async function deleteAnswer(request: VideoRequest, answerId: number) {
  const found = await change(request.id, async (row, bin) => {
    const answer = row.answers.find((item) => item.id === answerId)
    if (!answer) return false
    if (!row.sentAt) {
      await drop(answer, bin)
      return true
    }
    return takeBack(answer, bin)
  })
  return !!found
}

/** Hands everything to the team. From here on answers can only be deleted. */
export async function sendAnswers(request: VideoRequest) {
  const sent = await change(request.id, async (row, bin) => {
    // The second of two clicks.
    if (row.sentAt) return false
    refuseUnlessOpen(row)
    const answers = row.answers.filter((answer) => answer.finishedAt !== null)
    const positions = answers.map((answer) => answer.position)
    if (unanswered(row.questions.length, positions).length) {
      throw new VideoRefused('Answer every question first, on video or in writing.')
    }
    for (const answer of row.answers) if (!answer.finishedAt) await drop(answer, bin)
    row.sentAt = DateTime.now()
    if (answers.some((answer) => answer.fileKey)) {
      row.deleteVideosAt = row.sentAt.plus({ days: VIDEO_KEEP_DAYS })
    }
    return true
  })
  if (sent) await tellTeam(request.application)
  return !!sent
}

/** Whom an email to the team goes to: everyone in the company. */
async function teamAddresses(companyId: number): Promise<string[]> {
  const team = await User.query()
    .whereIn('id', (q) =>
      q.from('company_members').where('company_id', companyId).select('user_id')
    )
    .select('email')
  return team.map((member) => member.email)
}

async function tellTeam({ id, job }: Application) {
  const team = await teamAddresses(job.companyId)
  if (team.length === 0) return
  await mail.sendLater(new VideoAnswersSentNotification(team, job.title, id))
}

/* --------------------------------------------------------------- watching */

/** For the route that plays them: the candidate, or the team once it was sent. */
export async function videoToPlay(id: number, userId: number) {
  const answer = await VideoAnswer.query()
    .where('id', id)
    .preload('request', (q) => q.preload('application', (a) => a.preload('job')))
    .first()
  if (!answer || !answer.container || !hasVideo(answer.request, answer)) return null
  const { application, sentAt } = answer.request
  if (application.candidateId !== userId) {
    const member = await CompanyMember.query()
      .where('user_id', userId)
      .where('company_id', application.job.companyId)
      .first()
    if (!member || !sentAt) return null
  }
  return { key: answer.fileKey!, contentType: VIDEO_CONTENT_TYPES[answer.container] }
}

/* ---------------------------------------------------------------- cleaning */

/**
 * For the scheduler: uploads nobody went on with, answers that were not sent
 * in time, recordings whose time is up, and files without a row. Returns how
 * many answers and files are gone.
 */
export async function sweepVideos(): Promise<number> {
  const now = DateTime.now()
  const stuck = now.minus({ hours: VIDEO_UPLOAD_HOURS })
  const isStuck = (answer: VideoAnswer) =>
    answer.finishedAt === null && (answer.updatedAt ?? answer.createdAt) < stuck
  const due = await VideoRequest.query()
    .where((q) => q.whereNull('sent_at').where('expires_at', '<=', now.toJSDate()).has('answers'))
    .orWhere((q) =>
      q
        .where('delete_videos_at', '<=', now.toJSDate())
        .whereHas('answers', (a) => a.whereNotNull('file_key'))
    )
    .orWhereHas('answers', (a) =>
      a.whereNull('finished_at').where('updated_at', '<', stuck.toJSDate())
    )
    .select('id')

  let deleted = 0
  for (const { id } of due) {
    try {
      const gone = await change(id, async (row, bin) => {
        let count = 0
        for (const answer of row.answers) {
          if (row.sentAt) {
            if (!hasVideo(row, answer) && (await takeBack(answer, bin))) count += 1
          } else if (mayAskAgain(row) || isStuck(answer)) {
            await drop(answer, bin)
            count += 1
          }
        }
        return count
      })
      deleted += gone ?? 0
    } catch (error) {
      logger.error({ err: error, request: id }, 'could not tidy up video answers')
    }
  }
  deleted += await deleteUnknownMedia('videos', stuck.toJSDate(), async (keys) => {
    const rows = await VideoAnswer.query().whereIn('file_key', keys).select('file_key')
    return rows.map((row) => row.fileKey!)
  })
  return deleted
}

/**
 * Deletes all of this for these applications, for deleting an account, and
 * returns the files to delete after the commit. The rows are locked in the
 * order in which everything else here locks them, so no part of a recording
 * arrives in between.
 */
export async function removeVideoRequests(
  applicationIds: number[],
  trx: TransactionClientContract
): Promise<string[]> {
  await trx
    .from('applications')
    .whereIn('id', applicationIds)
    .orderBy('id')
    .forUpdate()
    .select('id')
  const requests = await trx
    .from('video_requests')
    .whereIn('application_id', applicationIds)
    .forUpdate()
    .select('id')
  const ids = requests.map((row) => row.id as number)
  const rows = await trx
    .from('video_answers')
    .whereIn('video_request_id', ids)
    .whereNotNull('file_key')
    .select('file_key')
  await trx.from('video_requests').whereIn('id', ids).delete()
  return rows.map((row) => row.file_key as string)
}
