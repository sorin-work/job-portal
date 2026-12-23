import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { shownOn } from '#services/general_interview_service'
import {
  ScoringRefused,
  correctScore,
  removeCorrection,
  scoreGeneralNow,
} from '#services/scorecard_service'
import { findApplication } from '#services/team_scope'
import { scoreCorrectionValidator } from '#validators/scorecard'
import type { GeneralField } from '#domain/general_interview'

/**
 * The scores of a general interview, from the application it is attached to.
 * The address has the id of the interview that was on the page: when the
 * candidate has taken a new one or taken it off since, nothing is changed. The
 * message is the same for both and for an id that never was there.
 */
export default class GeneralInterviewsController {
  async score(ctx: HttpContext) {
    return this.#onShown(ctx, async ({ interviewId, field, companyId, applicationId }) => {
      const { started } = await scoreGeneralNow(interviewId)
      if (!started) return true
      await audit(ctx, 'interview.score', {
        companyId,
        subject: { type: 'application', id: applicationId },
        meta: { general: field },
      })
      return true
    })
  }

  async correct(ctx: HttpContext) {
    const { score, reason } = await ctx.request.validateUsing(scoreCorrectionValidator)
    const topic = Number(ctx.params.topic)
    return this.#onShown(ctx, async ({ interviewId, field, companyId, applicationId }) => {
      const corrected = await correctScore({ interviewId, companyId }, topic, ctx.auth.user!, {
        score,
        reason: reason ?? null,
      })
      if (!corrected) return false
      await audit(ctx, 'interview.score_correct', {
        companyId,
        subject: { type: 'application', id: applicationId },
        meta: { general: field, topic: topic + 1, suggested: corrected.suggested, score },
      })
      return true
    })
  }

  async restore(ctx: HttpContext) {
    const topic = Number(ctx.params.topic)
    return this.#onShown(ctx, async ({ interviewId, field, companyId, applicationId }) => {
      const removed = await removeCorrection({ interviewId, companyId }, topic)
      if (!removed) return true
      await audit(ctx, 'interview.score_restore', {
        companyId,
        subject: { type: 'application', id: applicationId },
        meta: { general: field, topic: topic + 1, suggested: removed.suggested },
      })
      return true
    })
  }

  async #onShown(
    { params, company, membership, response, session }: HttpContext,
    action: (on: {
      interviewId: number
      field: GeneralField
      companyId: number
      applicationId: number
    }) => Promise<boolean>
  ) {
    const application = await findApplication({ company, membership }, params.id)
    const shown = await shownOn(application)
    const interview = shown.find(({ id }) => id === Number(params.interview))
    try {
      const done =
        !!interview &&
        (await action({
          interviewId: interview.id,
          field: interview.field!,
          companyId: company.id,
          applicationId: application.id,
        }))
      if (!done) {
        session.flash('error', 'This page was out of date, so nothing was changed.')
      }
    } catch (error) {
      if (!(error instanceof ScoringRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/employer/applications/${application.id}`)
  }
}
