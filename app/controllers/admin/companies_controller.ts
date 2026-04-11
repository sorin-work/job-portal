import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import Company from '#models/company'
import { moderationReasonValidator } from '#validators/moderation'
import { notifyOwners } from '#services/moderation_service'
import { escapeLike } from '#services/job_search_service'

export default class AdminCompaniesController {
  async index({ inertia, request }: HttpContext) {
    const q = String(request.input('q', '')).trim().slice(0, 100)
    const page = Math.max(1, Number(request.input('page')) || 1)
    const query = Company.query()
      .select('companies.*')
      .select(
        Company.query()
          .from('jobs')
          .whereColumn('jobs.company_id', 'companies.id')
          .where('jobs.status', 'published')
          .count('*')
          .as('published_jobs')
      )
      .select(
        Company.query()
          .from('company_members')
          .whereColumn('company_members.company_id', 'companies.id')
          .count('*')
          .as('members')
      )
      .orderBy('companies.name')
    if (q) query.whereRaw("companies.name ILIKE ? ESCAPE '\\'", [`%${escapeLike(q)}%`])
    const result = await query.paginate(page, 50)

    return inertia.render('admin/companies', {
      q,
      companies: result.all().map((company) => ({
        id: company.id,
        name: company.name,
        slug: company.slug,
        suspended: company.isSuspended,
        suspendedReason: company.suspendedReason,
        publishedJobs: Number(company.$extras.published_jobs ?? 0),
        members: Number(company.$extras.members ?? 0),
        createdAt: company.createdAt.toISO(),
      })),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage, total: result.total },
    })
  }

  async suspend({ params, request, response, session }: HttpContext) {
    const company = await Company.findOrFail(Number(params.id) || 0)
    const { reason } = await request.validateUsing(moderationReasonValidator)
    company.merge({ suspendedAt: DateTime.now(), suspendedReason: reason })
    await company.save()
    await notifyOwners(company, { kind: 'company_suspended', reason })
    session.flash('success', `${company.name} is suspended.`)
    return response.redirect().back()
  }

  async restore({ params, response, session }: HttpContext) {
    const company = await Company.findOrFail(Number(params.id) || 0)
    company.merge({ suspendedAt: null, suspendedReason: null })
    await company.save()
    await notifyOwners(company, { kind: 'company_restored' })
    session.flash('success', `${company.name} is no longer suspended.`)
    return response.redirect().back()
  }
}
