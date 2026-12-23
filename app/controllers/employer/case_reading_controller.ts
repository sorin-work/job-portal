import type { HttpContext } from '@adonisjs/core/http'
import { caseReport } from '#presenters/case_presenter'
import { audit } from '#services/audit'
import { removeLevel, setLevel, suggestNow } from '#services/case_reading'
import { CaseRefused } from '#services/case_service'
import { findApplication } from '#services/team_scope'
import { caseLevelValidator, suggestNowValidator } from '#validators/written_case'

/**
 * Reading an answer next to the list of what a good one shows. Neither a level
 * nor a suggestion touches the application: moving it stays a click of its own.
 */
export default class CaseReadingController {
  async show({ inertia, params, company, membership }: HttpContext) {
    const application = await findApplication({ company, membership }, params.id)
    return inertia.render('employer/applicants/case', {
      application: { id: application.id, name: application.candidateName },
      job: { id: application.job.id, title: application.job.title },
      answer: await caseReport(application),
    })
  }

  /** Starts the work and answers at once; the page looks for the result. */
  async suggest(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const application = await findApplication(ctx, params.id)
    const { replaces } = await request.validateUsing(suggestNowValidator)
    try {
      if (await suggestNow(application, replaces ?? null)) {
        await audit(ctx, 'case.suggest', {
          companyId: company.id,
          subject: { type: 'application', id: application.id },
          meta: { job: application.jobId, again: !!replaces },
        })
      }
    } catch (error) {
      if (!(error instanceof CaseRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/employer/applications/${application.id}/case`)
  }

  async setLevel(ctx: HttpContext) {
    const { params, request, response, company, auth } = ctx
    const application = await findApplication(ctx, params.id)
    const { level, reason } = await request.validateUsing(caseLevelValidator)
    const point = Number(params.point)
    const given = { level, reason: reason ?? null }
    const set = await setLevel(application, point, auth.user!, given)
    if (!set) return response.abort('Not found', 404)
    // Numbers only: the point and the reason are for the page.
    await audit(ctx, 'case.level', {
      companyId: company.id,
      subject: { type: 'application', id: application.id },
      meta: { point: point + 1, suggested: set.suggested, level },
    })
    return response.redirect().toPath(`/employer/applications/${application.id}/case`)
  }

  async removeLevel(ctx: HttpContext) {
    const { params, response, company } = ctx
    const application = await findApplication(ctx, params.id)
    const point = Number(params.point)
    const removed = await removeLevel(application, point)
    if (removed) {
      await audit(ctx, 'case.level_remove', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { point: point + 1, suggested: removed.suggested },
      })
    }
    return response.redirect().toPath(`/employer/applications/${application.id}/case`)
  }
}
