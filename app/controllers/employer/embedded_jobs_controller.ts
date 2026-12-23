import type { HttpContext } from '@adonisjs/core/http'
import { companyRef } from '#domain/embedded_jobs'
import { appliedFromSite } from '#services/embedded_jobs'
import { appUrl } from '#services/links'

/** Where a company copies what goes on its own site. */
export default class EmbeddedJobsController {
  async show({ inertia, company }: HttpContext) {
    return inertia.render('employer/embedded_jobs', {
      origin: appUrl(),
      company: companyRef(company),
      applied: await appliedFromSite(company.id),
    })
  }
}
