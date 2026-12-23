import type { HttpContext } from '@adonisjs/core/http'
import { interviewForCandidate } from '#presenters/interview_presenter'
import {
  InterviewRefused,
  askForPerson,
  findForCandidate,
  hasNewClock,
  saveAnswer,
  start,
  takeTurn,
} from '#services/interview_service'
import { choiceAtStart } from '#services/adjustments'
import { LlmError } from '#services/llm/index'
import { INTERVIEW_ANSWER_MAX, TERMS_WITH_GENERAL, agreedTerms } from '#domain/interview'
import { practiceOffered } from '#services/practice_interview_service'
import { tidyRecordings, wasSpoken } from '#services/recording_service'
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
      practice: interview.status === 'invited' && (await practiceOffered()),
    })
  }

  async start(ctx: HttpContext) {
    const { params, auth, request, session } = ctx
    const interview = await findForCandidate(auth.user!.id, params.id)
    if (request.input('consent') !== true) {
      session.flash('error', 'Please agree first, or ask to talk to a person.')
      return this.#back(ctx, interview.id)
    }
    const terms = agreedTerms(request.input('terms'))
    // Before that version nobody was told who reads a general interview.
    if (interview.field && terms < TERMS_WITH_GENERAL) {
      session.flash('error', 'What happens to your answers has changed. Please read it again.')
      return this.#back(ctx, interview.id)
    }
    const moreTime = await choiceAtStart(auth.user!.id, request.only(['moreTime', 'always']))
    await this.#refusable(ctx, () => start(interview, terms, moreTime))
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
      // What the browser noted about typing says nothing about speaking. Asked
      // first, because the recordings go with the answer.
      const spoken = await wasSpoken(interview, data.question)
      const result = await saveAnswer(
        interview,
        data.question,
        data.body ?? '',
        spoken ? undefined : request.input('signals')
      )
      await tidyRecordings(interview.id)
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
    // The team let them continue: that is a start like the first one.
    const moreTime = hasNewClock(interview)
      ? await choiceAtStart(auth.user!.id, request.only(['moreTime', 'always']))
      : undefined
    try {
      await takeTurn(interview, () => !connection.destroyed, moreTime)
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
        await tidyRecordings(interview.id)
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
