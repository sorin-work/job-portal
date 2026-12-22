import type { HttpContext } from '@adonisjs/core/http'
import Company from '#models/company'
import Job from '#models/job'
import { serializeJobCard } from '#presenters/job_presenter'
import { companyMeta } from '#services/page_meta'

export default class CompaniesController {
  async show({ inertia, params, response }: HttpContext) {
    const company = await Company.query()
      .where('slug', String(params.slug))
      .whereNull('suspended_at')
      .first()
    if (!company) return response.notFound()

    const jobs = await Job.query()
      .withScopes((scopes) => scopes.listed())
      .where('company_id', company.id)
      .preload('company')
      .preload('tags')
      .orderBy('published_at', 'desc')

    return inertia.render(
      'companies/show',
      {
        company: {
          name: company.name,
          slug: company.slug,
          isHouse: company.isHouse,
          website: company.website,
          location: company.location,
          about: company.about,
        },
        jobs: jobs.map(serializeJobCard),
      },
      { meta: companyMeta(company, jobs.length) }
    )
  }
}
