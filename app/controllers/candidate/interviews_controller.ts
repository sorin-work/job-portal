import type { HttpContext } from '@adonisjs/core/http'
import { interviewForCandidate } from '#presenters/interview_presenter'
import {
  InterviewRefused,
  askForPerson,
  findForCandidate,
  saveAnswer,
  start,
  takeTurn,
} from '#services/interview_service'
import { LlmError } from '#services/llm/index'
import { INTERVIEW_ANSWER_MAX, INTERVIEW_TERMS } from '#domain/interview'
import { interviewAnswerValidator } from '#validators/interview'

/**
 * The candidate's side of an interview. Storing an answer and asking for the
 * next question are two requests: the first is quick and safe, the second
 * waits for the model and can be repeated.
 */
export default class InterviewsController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const interview = await findForCandidate(auth.user!.id, params.id)
    // Going back in the browser must not show an old question and clock.
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/interview', {
      interview: await interviewForCandidate(interview),
    })
  }

  async start(ctx: HttpContext) {
    const { params, auth, request, session } = ctx
    const interview = await findForCandidate(auth.user!.id, params.id)
    if (request.input('consent') !== true) {
      session.flash('error', 'Please agree first, or ask to talk to a person.')
      return this.#back(ctx, interview.id)
    }
    // A page can be open since before the explanation changed: what counts is
    // the one it showed. The first one did not say which it was.
    const shown = Number(request.input('terms'))
    const known = Number.isInteger(shown) && shown >= 1 && shown <= INTERVIEW_TERMS
    const terms = known ? shown : 1
    await this.#refusable(ctx, () => start(interview, terms))
    return this.#back(ctx, interview.id)
  }

  async answer(ctx: HttpContext) {
    const { params, auth, request, session } = ctx
    const interview = await findForCandidate(auth.user!.id, params.id)
    // Checked by hand: the default puts the whole answer into the session,
    // which is a cookie and too small for it.
    const [error, data] = await interviewAnswerValidator.tryValidate(request.all())
    if (error) {
      session.flash('error', `Keep the answer under ${INTERVIEW_ANSWER_MAX} characters.`)
      return this.#back(ctx, interview.id)
    }
    await this.#refusable(ctx, async () => {
      const result = await saveAnswer(interview, data.question, data.body ?? '')
      if (result === 'over' && data.body) {
        session.flash('error', 'The time was up before this answer arrived.')
      }
    })
    return this.#back(ctx, interview.id)
  }

  /**
   * JSON, because the page asks with fetch: this can take minutes, and a
   * proxy may give up before the model does. The page then looks for the
   * question by itself.
   */
  async next({ params, auth, request, response }: HttpContext) {
    const interview = await findForCandidate(auth.user!.id, params.id)
    const connection = request.request.socket
    try {
      await takeTurn(interview, () => !connection.destroyed)
      return { ok: true }
    } catch (error) {
      if (error instanceof LlmError) return response.status(503).send({ error: error.message })
      if (error instanceof InterviewRefused) {
        return response.status(409).send({ error: error.message })
      }
      throw error
    }
  }

  async person(ctx: HttpContext) {
    const { params, auth, session } = ctx
    const interview = await findForCandidate(auth.user!.id, params.id)
    await this.#refusable(ctx, async () => {
      if (await askForPerson(interview)) {
        session.flash('success', 'The team knows that you would rather talk to a person.')
      }
    })
    return this.#back(ctx, interview.id)
  }

  async #refusable({ session }: HttpContext, action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      if (!(error instanceof InterviewRefused)) throw error
      session.flash('error', error.message)
    }
  }

  #back({ response }: HttpContext, id: number) {
    return response.redirect().toPath(`/interviews/${id}`)
  }
}
