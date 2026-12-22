import { rm } from 'node:fs/promises'
import type { HttpContext } from '@adonisjs/core/http'
import { RECORDING_BYTES_MAX } from '#domain/recording'
import { InterviewRefused, findForCandidate } from '#services/interview_service'
import { LlmError } from '#services/llm/index'
import { deleteRecording, readAloud, storeRecording, writeDown } from '#services/recording_service'
import { recordingValidator, speechValidator } from '#validators/recording'

/**
 * Speaking and listening in an interview. JSON, because the page asks with
 * fetch while somebody types. Storing a recording is quick, writing it down
 * waits for a model and can be repeated, so they are two requests.
 */
export default class RecordingsController {
  async store({ params, auth, request, response }: HttpContext) {
    const interview = await findForCandidate(auth.user!.id, params.id)
    const file = request.file('audio', { size: RECORDING_BYTES_MAX })
    try {
      const { question, keep } = await request.validateUsing(recordingValidator)
      if (file?.errors.some((error) => error.type === 'size')) {
        return response.status(413).send({ error: 'This recording is too large. Make it shorter.' })
      }
      if (!file?.isValid || !file.tmpPath) {
        return response.status(422).send({ error: 'The recording did not arrive. Try again.' })
      }
      const recording = await storeRecording(interview, {
        question,
        keep: keep ?? false,
        path: file.tmpPath,
      })
      return { id: recording.id }
    } catch (error) {
      return this.#explain(error, response)
    } finally {
      // Somebody's voice has no business in the folder for temporary files.
      if (file?.tmpPath) await rm(file.tmpPath, { force: true })
    }
  }

  async writeDown({ params, auth, response }: HttpContext) {
    const interview = await findForCandidate(auth.user!.id, params.id)
    try {
      return { text: await writeDown(interview, Number(params.recordingId)) }
    } catch (error) {
      return this.#explain(error, response)
    }
  }

  async destroy({ params, auth, response }: HttpContext) {
    const interview = await findForCandidate(auth.user!.id, params.id)
    if (!(await deleteRecording(interview, Number(params.recordingId)))) return response.notFound()
    return response.redirect().toPath(`/interviews/${interview.id}`)
  }

  async speech({ params, auth, request, response }: HttpContext) {
    const interview = await findForCandidate(auth.user!.id, params.id)
    const { question } = await request.validateUsing(speechValidator)
    try {
      const sound = await readAloud(interview, question)
      // The page decodes it, so nobody has to know which format it is.
      response.header('content-type', 'application/octet-stream')
      response.header('cache-control', 'private, no-store')
      return response.send(sound)
    } catch (error) {
      return this.#explain(error, response)
    }
  }

  #explain(error: unknown, response: HttpContext['response']) {
    if (error instanceof LlmError) {
      return response.status(503).send({ error: error.message, retryable: error.retryable })
    }
    if (error instanceof InterviewRefused) {
      return response.status(409).send({ error: error.message })
    }
    throw error
  }
}
