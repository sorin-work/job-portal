import type { HttpContext } from '@adonisjs/core/http'
import Company from '#models/company'
import { explainUse } from '#presenters/auditor_presenter'
import { usesInForce } from '#services/auditor/sources'

/**
 * What models do at a company, for whoever may apply there. The words are those
 * of the company's own page. Which model it is stays out: that is a matter of
 * the company and the site, and they can be asked.
 */
export default class CompanyAiController {
  async show({ inertia, params, response }: HttpContext) {
    const company = await Company.query()
      .where('slug', String(params.slug))
      .whereNull('suspended_at')
      .first()
    if (!company) return response.notFound()
    const uses = await usesInForce(company.id)
    return inertia.render('companies/ai', {
      company: { name: company.name, slug: company.slug },
      uses: uses.map((use) => explainUse(use, { names: false })),
    })
  }
}
