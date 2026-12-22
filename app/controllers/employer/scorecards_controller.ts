import type { HttpContext } from '@adonisjs/core/http'
import { findApplication } from '#controllers/employer/applicants_controller'
import { audit } from '#services/audit'
import {
  ScoringRefused,
  correctScore,
  removeCorrection,
  scoreNow,
} from '#services/scorecard_service'
import { scoreCorrectionValidator, scoreNowValidator } from '#validators/scorecard'

/**
 * Asking for a scorecard and correcting it. Neither touches the application:
 * moving it stays a click of its own.
 */
export default class ScorecardsController {
  /** Starts the work and answers at once; the page looks for the result. */
  async store(ctx: HttpContext) {
    const { params, request, company } = ctx
    const application = await findApplication(company.id, params.id)
    const { replaces } = await request.validateUsing(scoreNowValidator)
    return this.#refusable(ctx, application.id, async () => {
      const { started } = await scoreNow(application, replaces ?? null)
      if (!started) return
      await audit(ctx, 'interview.score', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId, again: !!replaces },
      })
    })
  }

  async correct(ctx: HttpContext) {
    const { params, request, response, company, auth } = ctx
    const application = await findApplication(company.id, params.id)
    const { score, reason } = await request.validateUsing(scoreCorrectionValidator)
    return this.#refusable(ctx, application.id, async () => {
      const topic = Number(params.topic)
      const corrected = await correctScore(application, topic, auth.user!, {
        score,
        reason: reason ?? null,
      })
      if (!corrected) return response.abort('Not found', 404)
      // Numbers only: the topic and the reason are for the page.
      await audit(ctx, 'interview.score_correct', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { topic: topic + 1, suggested: corrected.suggested, score },
      })
    })
  }

  async restore(ctx: HttpContext) {
    const { params, company } = ctx
    const application = await findApplication(company.id, params.id)
    return this.#refusable(ctx, application.id, async () => {
      const topic = Number(params.topic)
      const removed = await removeCorrection(application, topic)
      if (!removed) return
      await audit(ctx, 'interview.score_restore', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { topic: topic + 1, suggested: removed.suggested },
      })
    })
  }

  async #refusable(ctx: HttpContext, applicationId: number, action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      if (!(error instanceof ScoringRefused)) throw error
      ctx.session.flash('error', error.message)
    }
    return ctx.response.redirect().toPath(`/employer/applications/${applicationId}`)
  }
}
