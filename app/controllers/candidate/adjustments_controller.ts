import type { HttpContext } from '@adonisjs/core/http'
import * as exercises from '#services/exercise_service'
import { InterviewRefused, findForCandidate as findInterview } from '#services/interview_service'
import * as skillTests from '#services/skill_test_service'
import { rememberChoice } from '#services/adjustments'
import { takeBack } from '#services/person_requests'
import { CODE_MAX, cleanText } from '#domain/coding'
import { timeChoiceValidator } from '#validators/adjustments'
import { submittedCodeValidator } from '#validators/coding'

/**
 * What a candidate changes about the time of an interview, a test or an
 * exercise, apart from the choice at the start, which comes with the start.
 * Nobody is told of any of it.
 */
export default class AdjustmentsController {
  /** The choice for every time, on the profile. */
  async time({ request, response, auth, session }: HttpContext) {
    const { moreTime } = await request.validateUsing(timeChoiceValidator)
    await rememberChoice(auth.getUserOrFail().id, moreTime)
    session.flash(
      'success',
      moreTime === 'none'
        ? 'Saved. From now on you start with the usual time.'
        : 'Saved. It is chosen already wherever you start, and you can change it there.'
    )
    return response.redirect().toPath('/profile')
  }

  /** The code comes along, because nothing is taken over during a break. */
  async exerciseBreak(ctx: HttpContext) {
    const { params, auth, request, response, session } = ctx
    const attempt = await exercises.findForCandidate(auth.getUserOrFail().id, params.id)
    // Checked by hand: the default puts the whole code into the session.
    const [error, data] = await submittedCodeValidator.tryValidate(request.all())
    if (error) session.flash('error', `Keep the code under ${CODE_MAX} characters.`)
    else {
      const code = cleanText(data.code ?? '', CODE_MAX)
      await this.#refusable(ctx, () =>
        exercises.takeBreak(attempt, { language: data.language, code })
      )
    }
    return response.redirect().toPath(`/exercises/${attempt.id}`)
  }

  async exerciseBack(ctx: HttpContext) {
    const { params, auth, response } = ctx
    const attempt = await exercises.findForCandidate(auth.getUserOrFail().id, params.id)
    await this.#refusable(ctx, () => exercises.comeBack(attempt))
    return response.redirect().toPath(`/exercises/${attempt.id}`)
  }

  async testBreak(ctx: HttpContext) {
    const { params, auth, response } = ctx
    await this.#refusable(ctx, () =>
      skillTests.takeBreak(auth.getUserOrFail().id, Number(params.id))
    )
    return response.redirect().back()
  }

  async testBack(ctx: HttpContext) {
    const { params, auth, response } = ctx
    await this.#refusable(ctx, () =>
      skillTests.comeBack(auth.getUserOrFail().id, Number(params.id))
    )
    return response.redirect().back()
  }

  /** The interview after all, while nobody has answered the wish for a person. */
  async takeBack({ params, auth, response, session }: HttpContext) {
    const interview = await findInterview(auth.getUserOrFail().id, params.id)
    if (!(await takeBack(interview))) {
      session.flash('error', 'That is not possible any more. The company has answered.')
    }
    return response.redirect().toPath(`/interviews/${interview.id}`)
  }

  async #refusable({ session }: HttpContext, action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      const refused =
        error instanceof exercises.ExerciseRefused ||
        error instanceof skillTests.SkillTestRefused ||
        error instanceof InterviewRefused
      if (!refused) throw error
      session.flash('error', error.message)
    }
  }
}
