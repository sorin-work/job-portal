import type { HttpContext } from '@adonisjs/core/http'
import { serializeRunningAttempt, testsFor } from '#presenters/skill_test_presenter'
import {
  SkillTestRefused,
  attemptsOf,
  saveAnswers,
  setShown,
  startAttempt,
} from '#services/skill_test_service'
import { choiceAtStart, standingChoice } from '#services/adjustments'
import { showTestValidator, skillAnswersValidator } from '#validators/skill_test'

/** Taking tests, for the candidate's own eyes. */
export default class SkillTestsController {
  async index({ inertia, auth }: HttpContext) {
    return inertia.render('candidate/skill_tests', {
      tests: await testsFor(auth.getUserOrFail().id),
    })
  }

  async show({ inertia, params, auth, response }: HttpContext) {
    const userId = auth.getUserOrFail().id
    const tests = await testsFor(userId)
    const test = tests.find((other) => other.id === Number(params.id))
    if (!test) return response.notFound()
    const attempts = await attemptsOf(userId)
    const attempt = attempts.find(
      (other) => other.status === 'running' && other.skillTestId === test.id
    )
    // Going back in the browser must not show old questions and an old clock.
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/skill_test', {
      test,
      attempt: attempt ? serializeRunningAttempt(attempt, test.minutes) : null,
      timeChoice: await standingChoice(userId),
    })
  }

  async start(ctx: HttpContext) {
    const { params, auth, request, response } = ctx
    const userId = auth.getUserOrFail().id
    const moreTime = await choiceAtStart(userId, request.only(['moreTime', 'always']))
    await refusable(ctx, () => startAttempt(userId, Number(params.id), moreTime))
    return response.redirect().toPath(`/skill-tests/${params.id}`)
  }

  /**
   * JSON, like finish: the page saves every tick with fetch and tries again
   * by itself while the connection is gone.
   */
  async save(ctx: HttpContext) {
    return this.#store(ctx, false)
  }

  async finish(ctx: HttpContext) {
    return this.#store(ctx, true)
  }

  async setShown(ctx: HttpContext) {
    const { params, auth, request, response, session } = ctx
    const { shown } = await request.validateUsing(showTestValidator)
    await refusable(ctx, async () => {
      await setShown(auth.getUserOrFail().id, Number(params.id), shown)
      session.flash(
        'success',
        shown
          ? 'Companies see this result from now on, wherever they see your skills.'
          : 'New applications and the talent pool do not have this result any more. Applications you sent keep their copy.'
      )
    })
    return response.redirect().back()
  }

  /** Says only whether it arrived in time, never how it went. */
  async #store({ params, auth, request, response }: HttpContext, handIn: boolean) {
    const { answers } = await request.validateUsing(skillAnswersValidator)
    try {
      const inTime = await saveAnswers(auth.getUserOrFail().id, Number(params.attemptId), answers, {
        handIn,
      })
      return { over: handIn || !inTime }
    } catch (error) {
      if (!(error instanceof SkillTestRefused)) throw error
      return response.status(422).send({ error: error.message })
    }
  }
}

async function refusable({ session }: HttpContext, work: () => Promise<unknown>) {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof SkillTestRefused)) throw error
    session.flash('error', error.message)
  }
}
