import type { HttpContext } from '@adonisjs/core/http'
import { parsePage } from '#domain/paging'
import { audit } from '#services/audit'
import { DateTime } from 'luxon'
import Company from '#models/company'
import { moderationReasonValidator } from '#validators/moderation'
import { notifyOwners } from '#services/moderation_service'
import { escapeLike } from '#services/job_search_service'

export default class AdminCompaniesController {
  async index({ inertia, request }: HttpContext) {
    const q = String(request.input('q', '')).trim().slice(0, 100)
    const page = parsePage(request.input('page'))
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
          // Not "members": that is the relation, and the number would be lost.
          .as('member_count')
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
        isHouse: company.isHouse,
        suspended: company.isSuspended,
        suspendedReason: company.suspendedReason,
        publishedJobs: Number(company.$extras.published_jobs ?? 0),
        members: Number(company.$extras.member_count ?? 0),
        createdAt: company.createdAt.toISO(),
      })),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage, total: result.total },
    })
  }

  async suspend(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const company = await Company.findOrFail(Number(params.id) || 0)
    if (company.isHouse) {
      session.flash('error', `${company.name} runs this site and cannot be suspended.`)
      return response.redirect().back()
    }
    const { reason } = await request.validateUsing(moderationReasonValidator)
    company.merge({ suspendedAt: DateTime.now(), suspendedReason: reason })
    await company.save()
    await notifyOwners(company, { kind: 'company_suspended', reason })
    await audit(ctx, 'admin.company_suspend', { companyId: company.id, meta: { reason } })
    session.flash('success', `${company.name} is suspended.`)
    return response.redirect().back()
  }

  async restore(ctx: HttpContext) {
    const { params, response, session } = ctx
    const company = await Company.findOrFail(Number(params.id) || 0)
    company.merge({ suspendedAt: null, suspendedReason: null })
    await company.save()
    await notifyOwners(company, { kind: 'company_restored' })
    await audit(ctx, 'admin.company_restore', { companyId: company.id })
    session.flash('success', `${company.name} is no longer suspended.`)
    return response.redirect().back()
  }
}
