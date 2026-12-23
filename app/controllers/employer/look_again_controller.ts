import type { HttpContext } from '@adonisjs/core/http'
import { findApplication } from '#controllers/employer/applicants_controller'
import { audit } from '#services/audit'
import { LookAgainRefused, answerRequest, releaseScorecard } from '#services/look_again_service'
import { lookAgainAnswerValidator } from '#validators/look_again'

/**
 * The team lets a candidate read how their interview was judged, and answers
 * when they ask a person to look again. Neither moves the application.
 */
export default class LookAgainController {
  async release(ctx: HttpContext) {
    const { auth, company, session } = ctx
    const application = await this.#application(ctx)
    return this.#refusable(ctx, application.id, async () => {
      if (!(await releaseScorecard(application.id, auth.user!))) return
      await audit(ctx, 'interview.release', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId },
      })
      session.flash('success', `${application.candidateName} can read it now and gets an email.`)
    })
  }

  async answer(ctx: HttpContext) {
    const { auth, company, request, session } = ctx
    const application = await this.#application(ctx)
    // By hand, because the default puts the text into the session cookie.
    const [error, data] = await lookAgainAnswerValidator.tryValidate(request.all())
    if (error) {
      const messages = error.messages as Array<{ field: string; message: string }>
      session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
      return this.#back(ctx, application.id)
    }
    const { answer, changed } = data
    return this.#refusable(ctx, application.id, async () => {
      const { late } = await answerRequest(application.id, auth.user!, { answer, changed })
      // Not the text: that is the candidate's and goes with their account.
      await audit(ctx, 'interview.look_again', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId, changed, late },
      })
      session.flash('success', `Your answer is sent. ${application.candidateName} gets an email.`)
    })
  }

  /** The one place where these routes find an application. */
  #application({ company, params }: HttpContext) {
    return findApplication(company.id, params.id)
  }

  async #refusable(ctx: HttpContext, applicationId: number, action: () => Promise<void>) {
    try {
      await action()
    } catch (error) {
      if (!(error instanceof LookAgainRefused)) throw error
      ctx.session.flash('error', error.message)
    }
    return this.#back(ctx, applicationId)
  }

  #back({ response }: HttpContext, applicationId: number) {
    return response.redirect().toPath(`/employer/applications/${applicationId}`)
  }
}
