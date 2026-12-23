import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type Interview from '#models/interview'
import type User from '#models/user'
import InterviewRecording from '#models/interview_recording'
import { INTERVIEW_BLOCKS, TERMS_WITH_RECORDING } from '#domain/interview'
import { inspectMedia } from '#domain/media_file'
import { isActive } from '#domain/pipeline'
import {
  AUDIO_CONTENT_TYPES,
  FORGOTTEN_AFTER_HOURS,
  RECORDINGS_PER_QUESTION,
  RECORDING_TRIES,
  outlivesQuestion,
  recordingProblem,
  type RecordingState,
} from '#domain/recording'
import {
  InterviewRefused,
  blockOf,
  change,
  findForApplication,
  modelContext,
  openQuestion,
  secondsLeftOf,
} from '#services/interview_service'
import { mayOpenApplication } from '#services/company_people'
import { speak, transcribe } from '#services/llm/audio'
import { LlmError, llmAvailable } from '#services/llm/index'
import { deleteMedia, deleteUnknownMedia, readMedia, storeMedia } from '#services/media_storage'

/**
 * Spoken answers. The browser sends a recording, a second request has a
 * model write it down, and the candidate corrects the text and sends it as
 * the answer it would have been anyway. So nothing here writes an answer.
 *
 * Changes happen under the lock of the interview's row, like those of the
 * interview itself, and files are deleted once that is committed.
 */

/** A run that has not been heard of for this long has died. */
const RUN_STALE_SECONDS = 60
const RUN_HEARTBEAT_MS = 15_000
/** No answer is that long; it only keeps a broken model out of the table. */
const TRANSCRIPT_MAX = 20_000

const GONE = 'This question is answered already, or its time is up.'

/* ------------------------------------------------------------- who may what */

/**
 * A general interview is typed: what its page says about recordings speaks of
 * one company that may listen, and there every attached one could.
 */
const wasTold = (interview: Interview) =>
  !interview.field && interview.termsVersion >= TERMS_WITH_RECORDING

/** Whether answers can be spoken in this interview at all. */
export async function mayRecord(interview: Interview) {
  return wasTold(interview) && (await llmAvailable('transcription'))
}

/** Whether a model reads the questions aloud; otherwise the browser can. */
export async function mayAskForSpeech(interview: Interview) {
  return wasTold(interview) && (await llmAvailable('speech'))
}

async function refuseIfBlocked(interview: Interview) {
  const block = await blockOf(interview)
  if (block) throw new InterviewRefused(INTERVIEW_BLOCKS[block])
}

/* ---------------------------------------------------------------- the clock */

/**
 * Nobody pays for a slow model, so the clock stands still while one writes
 * down what was said. What was used is booked, and the question counts as
 * opened a little later than now; the run moves that on with every sign of
 * life. If the run dies, the clock goes on by itself.
 */
function holdClock(interview: Interview) {
  if (!interview.questionOpenedAt) return
  const limit = (interview.guide?.minutes ?? 0) * 60
  // More than the limit on purpose, for a recording that ends with the time:
  // otherwise every one of them would bring back the time of grace.
  interview.secondsUsed = Math.round(limit - secondsLeftOf(interview))
  interview.questionOpenedAt = DateTime.now().plus({ seconds: RUN_STALE_SECONDS })
}

function releaseClock(interview: Interview) {
  const now = DateTime.now()
  if (interview.questionOpenedAt && interview.questionOpenedAt > now) {
    interview.questionOpenedAt = now
  }
}

/* ---------------------------------------------------------------- recording */

function isRunning(recording: InterviewRecording) {
  return (
    recording.runToken !== null &&
    recording.runAliveAt !== null &&
    recording.runAliveAt > DateTime.now().minus({ seconds: RUN_STALE_SECONDS })
  )
}

export function stateOf(recording: InterviewRecording): RecordingState {
  if (recording.transcribedAt) return 'done'
  if (isRunning(recording)) return 'running'
  return recording.problem ? 'failed' : 'waiting'
}

const recordingsOf = (interviewId: number, trx?: TransactionClientContract) =>
  InterviewRecording.query(trx ? { client: trx } : undefined)
    .where('interview_id', interviewId)
    .orderBy('id')

/** What was recorded for one question, the oldest first. */
export async function recordingsFor(interview: Interview, position: number) {
  return recordingsOf(interview.id).where('position', position)
}

/**
 * Whether a model wrote down something for this question. What the browser
 * notes about typing means nothing for such an answer. Ask before the answer
 * is saved, because after it the recordings are gone.
 */
export async function wasSpoken(interview: Interview, position: number) {
  const recordings = await recordingsFor(interview, position)
  return recordings.some((recording) => recording.transcribedAt !== null)
}

/**
 * Checks an uploaded file by what is in it and stores it for the question
 * that is open. `path` is where the upload lies; it stays there.
 */
export async function storeRecording(
  interview: Interview,
  upload: { question: number; path: string; keep: boolean }
): Promise<InterviewRecording> {
  await refuseIfBlocked(interview)
  if (!(await mayRecord(interview))) {
    throw new InterviewRefused('Answers cannot be spoken here. Please type yours.')
  }
  const bytes = await readFile(upload.path)
  const facts = inspectMedia(bytes)
  const problem = recordingProblem(facts)
  if (problem) throw new InterviewRefused(problem)

  const key = await storeMedia('recordings', facts!.container, upload.path)
  let stored: InterviewRecording | null | undefined
  try {
    stored = await change(interview.id, async (row, trx) => {
      if (openQuestion(row)?.position !== upload.question) return null
      const before = await recordingsOf(row.id, trx).where('position', upload.question)
      if (before.length >= RECORDINGS_PER_QUESTION) {
        throw new InterviewRefused('That was a lot of recordings. Please type the rest.')
      }
      return InterviewRecording.create(
        {
          interviewId: row.id,
          position: upload.question,
          fileKey: key,
          container: facts!.container,
          size: bytes.byteLength,
          seconds: Math.ceil(facts!.seconds),
          keep: upload.keep,
        },
        { client: trx }
      )
    })
  } finally {
    if (!stored) await deleteFiles([key])
  }
  if (!stored) throw new InterviewRefused(GONE)
  return stored
}

/**
 * Has a model write a recording down and returns the text. The recording is
 * claimed with a token under the lock and the model is asked without one. The
 * sound is deleted once the text is stored, unless the candidate wants it
 * kept; after a failure it stays for another try. Throws an LlmError then.
 */
export async function writeDown(interview: Interview, recordingId: number): Promise<string> {
  await refuseIfBlocked(interview)
  const token = randomUUID()
  const claimed = await change(interview.id, async (row, trx) => {
    const all = await recordingsOf(row.id, trx)
    const recording = all.find((item) => item.id === recordingId)
    if (!recording || openQuestion(row)?.position !== recording.position) return null
    if (recording.transcribedAt) return recording
    if (!recording.fileKey) return null
    if (all.some(isRunning)) {
      throw new InterviewRefused('A recording is being written down already. Please wait for it.')
    }
    if (recording.tries >= RECORDING_TRIES) {
      throw new InterviewRefused(
        'This recording could not be written down, however often we tried. Please type your answer.'
      )
    }
    recording.merge({ runToken: token, runAliveAt: DateTime.now(), problem: null })
    recording.tries += 1
    await recording.save()
    holdClock(row)
    return recording
  })
  if (!claimed) throw new InterviewRefused(GONE)
  if (claimed.runToken !== token) return claimed.transcript ?? ''

  /** Runs only while the claim stands; false when it is gone. */
  const mine = async (work: (recording: InterviewRecording, row: Interview) => void) =>
    change(interview.id, async (row, trx) => {
      const recording = await recordingsOf(row.id, trx)
        .where('id', recordingId)
        .where('run_token', token)
        .first()
      if (!recording) return false
      work(recording, row)
      await recording.save()
      return true
    })

  const heartbeat = setInterval(() => {
    mine((recording, row) => {
      recording.runAliveAt = DateTime.now()
      holdClock(row)
    }).catch((error: unknown) => logger.warn({ err: error }, 'recording: no heartbeat'))
  }, RUN_HEARTBEAT_MS)

  const key = claimed.fileKey!
  let text: string
  try {
    const { container } = claimed
    const file = {
      bytes: await readWhole(key),
      fileName: `answer.${container}`,
      contentType: AUDIO_CONTENT_TYPES[container],
    }
    // The candidate has begun, so a budget does not stop them any more.
    const said = await transcribe(file, { ...modelContext(interview), underway: true })
    text = said.text.slice(0, TRANSCRIPT_MAX)
  } catch (error) {
    await mine((recording, row) => {
      recording.merge({
        runToken: null,
        runAliveAt: null,
        problem: error instanceof LlmError ? error.message : 'Something went wrong on our side.',
      })
      releaseClock(row)
    })
    throw error
  } finally {
    clearInterval(heartbeat)
  }

  const saved = await mine((recording, row) => {
    recording.merge({
      runToken: null,
      runAliveAt: null,
      transcript: text,
      transcribedAt: DateTime.now(),
      ...(recording.keep ? {} : { fileKey: null }),
    })
    releaseClock(row)
  })
  // The answer was sent, or the recording deleted, while the model listened.
  if (!saved) throw new InterviewRefused(GONE)
  if (!claimed.keep) await deleteFiles([key])
  return text
}

async function readWhole(key: string): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of readMedia(key)) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

/**
 * The candidate wants a recording gone, one they agreed to keep included. The
 * row of an open question stays until the answer, so that deleting does not
 * reset how many there may be. False when there is no such recording.
 */
export async function deleteRecording(interview: Interview, recordingId: number) {
  let key: string | null = null
  const found = await change(interview.id, async (row, trx) => {
    const recording = await recordingsOf(row.id, trx).where('id', recordingId).first()
    if (!recording) return false
    key = recording.fileKey
    if (isRunning(recording)) releaseClock(row)
    if (openQuestion(row)?.position === recording.position) {
      recording.merge({
        fileKey: null,
        keep: false,
        transcript: null,
        transcribedAt: recording.transcribedAt ?? DateTime.now(),
        runToken: null,
        runAliveAt: null,
      })
      await recording.save()
    } else await recording.delete()
    return true
  })
  if (key) await deleteFiles([key])
  return !!found
}

/** The open question, read aloud by a model. */
export async function readAloud(interview: Interview, position: number): Promise<Buffer> {
  await refuseIfBlocked(interview)
  const question = openQuestion(interview)
  if (!question || question.position !== position || !interview.questionOpenedAt) {
    throw new InterviewRefused(GONE)
  }
  if (!(await mayAskForSpeech(interview))) {
    throw new InterviewRefused('This site has no voice set up.')
  }
  return speak(question.body, { ...modelContext(interview), underway: true })
}

/* --------------------------------------------------------------- afterwards */

const wasAnswered = (interview: Interview, position: number) =>
  interview.messages.some(
    (message) => message.role === 'candidate' && message.position === position + 1
  )

/**
 * Deletes what has done its work: everything about questions that are not
 * open any more, except the sound of sent answers the candidate agreed to
 * keep. What the model wrote goes in any case. Safe to call at any time, and
 * it never throws.
 */
export async function tidyRecordings(interviewId: number): Promise<number> {
  try {
    return (await recordingsOf(interviewId).first()) ? await tidy(interviewId) : 0
  } catch (error) {
    // The answer is saved whatever happens here, and the scheduler comes by.
    logger.error({ err: error, interview: interviewId }, 'could not tidy up recordings')
    return 0
  }
}

async function tidy(interviewId: number): Promise<number> {
  const forgotten = DateTime.now().minus({ hours: FORGOTTEN_AFTER_HOURS })
  const files: string[] = []
  await change(interviewId, async (row, trx) => {
    const open = openQuestion(row)?.position
    for (const recording of await recordingsOf(row.id, trx)) {
      const waits = recording.transcribedAt !== null || recording.createdAt > forgotten
      if (recording.position === open && waits) continue
      const stays = outlivesQuestion({
        keep: recording.keep,
        transcribed: recording.transcribedAt !== null,
        answered: wasAnswered(row, recording.position),
      })
      if (stays && recording.fileKey) {
        if (recording.transcript === null) continue
        recording.transcript = null
        await recording.save()
      } else {
        if (isRunning(recording)) releaseClock(row)
        if (recording.fileKey) files.push(recording.fileKey)
        await recording.delete()
      }
    }
  })
  await deleteFiles(files)
  return files.length
}

/**
 * For the scheduler: recordings nobody came back to, and files without a
 * row. Returns how many files are gone.
 */
export async function sweepRecordings(): Promise<number> {
  const unfinished = await InterviewRecording.query()
    .where((q) => q.whereNotNull('transcript').orWhereNull('transcribed_at').orWhere('keep', false))
    .distinct('interview_id')
  let deleted = 0
  for (const { interviewId } of unfinished) deleted += await tidyRecordings(interviewId)
  const before = DateTime.now().minus({ hours: FORGOTTEN_AFTER_HOURS }).toJSDate()
  deleted += await deleteUnknownMedia('recordings', before, async (keys) => {
    const rows = await InterviewRecording.query().whereIn('file_key', keys).select('file_key')
    return rows.map((row) => row.fileKey!)
  })
  return deleted
}

/**
 * The files of these applications, for deleting an account. The interviews
 * are locked, so no recording is added before they are gone.
 */
export async function recordingFilesOf(
  applicationIds: number[],
  trx: TransactionClientContract
): Promise<string[]> {
  const interviews = await trx
    .from('interviews')
    .whereIn('application_id', applicationIds)
    .forUpdate()
    .select('id')
  const rows = await trx
    .from('interview_recordings')
    .whereIn(
      'interview_id',
      interviews.map((row) => row.id as number)
    )
    .whereNotNull('file_key')
    .select('file_key')
  return rows.map((row) => row.file_key as string)
}

/** A file that cannot be deleted now is found by the scheduler later. */
export async function deleteFiles(keys: string[]) {
  for (const key of keys) {
    try {
      await deleteMedia(key)
    } catch (error) {
      logger.error({ err: error, key }, 'could not delete a recording')
    }
  }
}

/* ---------------------------------------------------------------- listening */

/** Kept recordings next to a sent answer, in the order of the questions. */
export async function keptRecordings(interview: Interview): Promise<InterviewRecording[]> {
  const kept = await InterviewRecording.query()
    .where('interview_id', interview.id)
    .where('keep', true)
    .whereNotNull('file_key')
    .whereNotNull('transcribed_at')
    .orderBy('position')
    .orderBy('id')
  return kept.filter((recording) => wasAnswered(interview, recording.position))
}

/** The team listens when it can read: once the interview is over. */
export async function recordingsForTeam(applicationId: number) {
  const interview = await findForApplication(applicationId)
  if (!interview) return null
  const over =
    interview.status === 'finished' ||
    interview.status === 'person' ||
    !isActive(interview.application.status)
  return over ? { interview, recordings: await keptRecordings(interview) } : null
}

/** For the route that plays them: the candidate, or a member of the company. */
export async function recordingToPlay(id: number, user: User) {
  const recording = await InterviewRecording.query()
    .where('id', id)
    .whereNotNull('file_key')
    .preload('interview', (q) => q.preload('application', (a) => a.preload('job')))
    .first()
  if (!recording) return null
  const { application } = recording.interview
  if (application.candidateId !== user.id) {
    const member = await mayOpenApplication(user, 'applicants.whole', application.id)
    const team = member && (await recordingsForTeam(application.id))
    if (!team || !team.recordings.some((item) => item.id === id)) return null
  }
  return { key: recording.fileKey!, contentType: AUDIO_CONTENT_TYPES[recording.container] }
}
