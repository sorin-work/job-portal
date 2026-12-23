import type { HttpContext } from '@adonisjs/core/http'
import type CaseAttempt from '#models/case_attempt'
import { caseForCandidate } from '#presenters/case_presenter'
import { choiceAtStart } from '#services/adjustments'
import { storePdf } from '#services/case_files'
import {
  CaseRefused,
  comeBack,
  decline,
  findForCandidate,
  handIn,
  hasNewClock,
  keepFile,
  removeFile,
  resume,
  saveText,
  start,
  takeBack,
  takeBreak,
} from '#services/case_service'
import { CASE_ANSWER_MAX, CASE_TERMS, cleanText } from '#domain/written_case'
import { caseAnswerValidator, caseFileValidator } from '#validators/written_case'

const TOO_LONG = `Keep the answer under ${CASE_ANSWER_MAX} characters, or hand it in as a PDF.`

/**
 * The candidate's side of a case. Saving is JSON, so that the page they write on
 * stays as it is; everything else is a form.
 */
export default class CasesController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const attempt = await findForCandidate(auth.user!.id, params.id)
    // Going back in the browser must not show an old clock.
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/case', { attempt: await caseForCandidate(attempt) })
  }

  async start(ctx: HttpContext) {
    const { auth, request, session } = ctx
    return this.#act(ctx, async (attempt) => {
      if (request.input('consent') !== true || request.input('terms') !== CASE_TERMS) {
        session.flash('error', 'Please read the explanation and agree to it first.')
        return
      }
      const moreTime = await choiceAtStart(auth.user!.id, request.only(['moreTime', 'always']))
      // What was on their page, not what is true by now.
      const toldOfModel = request.input('modelReads') === true
      await start(attempt, { terms: CASE_TERMS, toldOfModel, moreTime })
    })
  }

  async save({ params, auth, request, response }: HttpContext) {
    const attempt = await findForCandidate(auth.user!.id, params.id)
    const text = await this.#text(request.all())
    if (text === 'too_long') return response.status(422).send({ error: TOO_LONG })
    try {
      return { saved: await saveText(attempt, text ?? '') }
    } catch (error) {
      if (!(error instanceof CaseRefused)) throw error
      return response.status(409).send({ error: error.message })
    }
  }

  /** What is wrong with a file is said next to it. */
  async addFile({ params, auth, request, response, session }: HttpContext) {
    const attempt = await findForCandidate(auth.user!.id, params.id)
    const { file } = await request.validateUsing(caseFileValidator)
    try {
      await keepFile(attempt, await storePdf(file, 'answer'))
    } catch (error) {
      if (!(error instanceof CaseRefused)) throw error
      session.flashErrors({ file: error.message })
    }
    return response.redirect().toPath(`/cases/${attempt.id}`)
  }

  async removeFile(ctx: HttpContext) {
    return this.#act(ctx, removeFile)
  }

  async takeBreak(ctx: HttpContext) {
    return this.#withText(ctx, takeBreak)
  }

  async comeBack(ctx: HttpContext) {
    return this.#act(ctx, comeBack)
  }

  async resume(ctx: HttpContext) {
    const { auth, request } = ctx
    return this.#act(ctx, async (attempt) => {
      if (!hasNewClock(attempt)) return
      // The team let them continue: that is a start like the first one.
      const more = request.only(['moreTime', 'always'])
      await resume(attempt, await choiceAtStart(auth.user!.id, more))
    })
  }

  async handIn(ctx: HttpContext) {
    return this.#withText(ctx, async (attempt, text) => {
      if ((await handIn(attempt, text)) === 'over') {
        ctx.session.flash('error', 'It was over already. The company has the answer from before.')
      }
    })
  }

  async decline(ctx: HttpContext) {
    return this.#act(ctx, async (attempt) => {
      if (await decline(attempt)) {
        ctx.session.flash(
          'success',
          'The team knows that you would rather show your work in another way.'
        )
      }
    })
  }

  async takeBack(ctx: HttpContext) {
    return this.#act(ctx, async (attempt) => {
      if (!(await takeBack(attempt))) {
        ctx.session.flash('error', 'That is not possible any more.')
      }
    })
  }

  /** For what ends the writing: without a text the one that was saved counts. */
  #withText(
    ctx: HttpContext,
    action: (attempt: CaseAttempt, text: string | null) => Promise<void>
  ) {
    return this.#act(ctx, async (attempt) => {
      const text = await this.#text(ctx.request.all())
      // The limit is on the page as well, so this is not somebody in a hurry.
      if (text === 'too_long') throw new CaseRefused(TOO_LONG)
      await action(attempt, text)
    })
  }

  /**
   * Null when none was sent. Checked by hand: the default puts the whole text
   * into the session, which is a cookie and too small for it.
   */
  async #text(input: Record<string, unknown>): Promise<string | null | 'too_long'> {
    const [error, data] = await caseAnswerValidator.tryValidate(input)
    if (error) return 'too_long'
    return data.text === undefined ? null : cleanText(data.text ?? '', CASE_ANSWER_MAX)
  }

  async #act(ctx: HttpContext, action: (attempt: CaseAttempt) => Promise<unknown>) {
    const { params, auth, session, response } = ctx
    const attempt = await findForCandidate(auth.user!.id, params.id)
    try {
      await action(attempt)
    } catch (error) {
      if (!(error instanceof CaseRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/cases/${attempt.id}`)
  }
}
