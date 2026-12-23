import type { HttpContext } from '@adonisjs/core/http'
import { LlmError } from '#services/llm/index'
import {
  PracticeFailed,
  PracticeRefused,
  answerPractice,
  practiceStatus,
  practiceTopics,
  startPractice,
} from '#services/practice_interview_service'
import { INTERVIEW_ANSWER_MAX } from '#domain/interview'
import { practiceAnswerValidator, practiceStartValidator } from '#validators/practice_interview'

/**
 * Practice interviews. The page asks with fetch and keeps the conversation;
 * nothing of it goes into the session, a flash message or the log.
 */
export default class PracticeInterviewsController {
  async show({ inertia, auth, response }: HttpContext) {
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/practice_interview', {
      practice: { ...(await practiceStatus(auth.user!.id)), fields: await practiceTopics() },
    })
  }

  async start(ctx: HttpContext) {
    const { auth, request, response } = ctx
    const [error, data] = await practiceStartValidator.tryValidate(request.all())
    if (error) return response.status(422).send({ error: 'Pick a topic first.' })
    const connection = request.request.socket
    return this.#answered(ctx, () => startPractice(auth.user!, data, () => !connection.destroyed))
  }

  async answer(ctx: HttpContext) {
    const { auth, request, response } = ctx
    // Checked by hand: the default may put what was typed into the session.
    const [error, data] = await practiceAnswerValidator.tryValidate(request.all())
    if (error) {
      return response
        .status(422)
        .send({ error: `Write an answer of up to ${INTERVIEW_ANSWER_MAX} characters.` })
    }
    return this.#answered(ctx, () => answerPractice(auth.user!, data))
  }

  async #answered({ auth, response }: HttpContext, work: () => Promise<object>) {
    response.header('cache-control', 'private, no-store')
    try {
      const result = await work()
      const { left } = await practiceStatus(auth.user!.id)
      return { ...result, left }
    } catch (error) {
      if (error instanceof PracticeRefused) {
        return response.status(409).send({ error: error.message })
      }
      if (error instanceof PracticeFailed) {
        // Anything else is a fault of the app, for the log.
        if (!(error.reason instanceof LlmError)) throw error.reason
        const counted = error.counts
          ? 'This practice counts all the same, because this happened several times this month.'
          : 'This practice is not counted.'
        return response.status(503).send({ error: `${error.reason.message} ${counted}` })
      }
      throw error
    }
  }
}
