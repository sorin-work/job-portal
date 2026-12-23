import type { HttpContext } from '@adonisjs/core/http'
import { exerciseForCandidate } from '#presenters/exercise_presenter'
import {
  ExerciseRefused,
  decline,
  findForCandidate,
  handIn,
  hasNewClock,
  resume,
  runCode,
  saveCode,
  start,
} from '#services/exercise_service'
import { choiceAtStart } from '#services/adjustments'
import { RunnerUnavailable } from '#services/code_runner/runner'
import { CODE_MAX, EXERCISE_TERMS, cleanText } from '#domain/coding'
import { submittedCodeValidator } from '#validators/coding'

/**
 * The candidate's side of a coding exercise. Running and saving are JSON, so
 * that the page with the editor stays as it is; everything else is a form.
 */
export default class ExercisesController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const attempt = await findForCandidate(auth.user!.id, params.id)
    // Going back in the browser must not show an old clock.
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/exercise', { exercise: await exerciseForCandidate(attempt) })
  }

  async start(ctx: HttpContext) {
    const { params, auth, request, session } = ctx
    const attempt = await findForCandidate(auth.user!.id, params.id)
    if (request.input('consent') !== true || request.input('terms') !== EXERCISE_TERMS) {
      session.flash('error', 'Please read the explanation and agree to it first.')
      return this.#back(ctx, attempt.id)
    }
    const moreTime = await choiceAtStart(auth.user!.id, request.only(['moreTime', 'always']))
    await this.#refusable(ctx, () => start(attempt, EXERCISE_TERMS, moreTime))
    return this.#back(ctx, attempt.id)
  }

  /** Waits for the runner. The page looks for the results by itself if this is cut off. */
  async run(ctx: HttpContext) {
    const { params, auth, response } = ctx
    const attempt = await findForCandidate(auth.user!.id, params.id)
    const submitted = await this.#submitted(ctx)
    if (!submitted) return response.status(422).send({ error: TOO_LONG })
    try {
      await runCode(attempt, submitted)
      return { ok: true }
    } catch (error) {
      if (error instanceof RunnerUnavailable) {
        return response.status(503).send({ error: error.message })
      }
      if (error instanceof ExerciseRefused) {
        return response.status(409).send({ error: error.message })
      }
      throw error
    }
  }

  async save(ctx: HttpContext) {
    const { params, auth, response } = ctx
    const attempt = await findForCandidate(auth.user!.id, params.id)
    const submitted = await this.#submitted(ctx)
    if (!submitted) return response.status(422).send({ error: TOO_LONG })
    try {
      return { saved: await saveCode(attempt, submitted) }
    } catch (error) {
      if (!(error instanceof ExerciseRefused)) throw error
      return response.status(409).send({ error: error.message })
    }
  }

  async resume(ctx: HttpContext) {
    const { params, auth, request } = ctx
    const attempt = await findForCandidate(auth.user!.id, params.id)
    // The team let them continue: that is a start like the first one.
    const moreTime = hasNewClock(attempt)
      ? await choiceAtStart(auth.user!.id, request.only(['moreTime', 'always']))
      : undefined
    await this.#refusable(ctx, () => resume(attempt, request.input('without') === true, moreTime))
    return this.#back(ctx, attempt.id)
  }

  async handIn(ctx: HttpContext) {
    const { params, auth, session } = ctx
    const attempt = await findForCandidate(auth.user!.id, params.id)
    const submitted = await this.#submitted(ctx)
    // The limit is on the page as well, so this is not somebody in a hurry.
    if (!submitted) {
      session.flash('error', TOO_LONG)
      return this.#back(ctx, attempt.id)
    }
    await this.#refusable(ctx, async () => {
      if ((await handIn(attempt, submitted)) === 'over') {
        session.flash('error', 'It was over already. The company has the code from before.')
      }
    })
    return this.#back(ctx, attempt.id)
  }

  async decline(ctx: HttpContext) {
    const { params, auth, session } = ctx
    const attempt = await findForCandidate(auth.user!.id, params.id)
    await this.#refusable(ctx, async () => {
      if (await decline(attempt)) {
        session.flash('success', 'The team knows that you would rather show your work another way.')
      }
    })
    return this.#back(ctx, attempt.id)
  }

  /**
   * Checked by hand: the default puts the whole code into the session, which
   * is a cookie and too small for it.
   */
  async #submitted({ request }: HttpContext) {
    const [error, data] = await submittedCodeValidator.tryValidate(request.all())
    return error ? null : { language: data.language, code: cleanText(data.code ?? '', CODE_MAX) }
  }

  async #refusable({ session }: HttpContext, action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      if (!(error instanceof ExerciseRefused)) throw error
      session.flash('error', error.message)
    }
  }

  #back({ response }: HttpContext, id: number) {
    return response.redirect().toPath(`/exercises/${id}`)
  }
}

const TOO_LONG = `Keep the code under ${CODE_MAX} characters.`
