import type { HttpContext } from '@adonisjs/core/http'
import { auditorMonths, auditorPeriodProblem } from '#domain/auditor_file'
import { explainUse } from '#presenters/auditor_presenter'
import { audit } from '#services/audit'
import { auditorFile } from '#services/auditor/file'
import { usesInForce } from '#services/auditor/sources'
import { auditorPeriodValidator } from '#validators/auditor'

const PAGE = '/employer/ai'

/**
 * What models do for the company, and the file about what they suggested. The
 * page is about settings and no applicant, so it is the same for everybody who
 * may open it; the file is about all of them and for owners.
 */
export default class AuditorController {
  async show({ inertia, company, membership }: HttpContext) {
    const uses = await usesInForce(company.id)
    return inertia.render('employer/ai', {
      uses: uses.map((use) => explainUse(use, { names: true })),
      publicPage: company.isSuspended ? null : `/companies/${company.slug}/ai`,
      months: membership.may('ai_record.export')
        ? auditorMonths(new Date(), company.createdAt.toJSDate())
        : null,
    })
  }

  async file(ctx: HttpContext) {
    const { request, response, company, session } = ctx
    const period = await request.validateUsing(auditorPeriodValidator)
    const problem = auditorPeriodProblem(period, new Date())
    if (problem) {
      session.flash('error', problem)
      return response.redirect().toPath(PAGE)
    }
    const { zip, rows } = await auditorFile(company.id, period)
    await audit(ctx, 'company.ai_record', { companyId: company.id, meta: { ...period, rows } })
    const name = `ai-record-${period.from}-to-${period.to}.zip`
    response.header('content-type', 'application/zip')
    response.header('content-disposition', `attachment; filename="${name}"`)
    response.header('cache-control', 'private, no-store')
    return response.send(zip)
  }
}
