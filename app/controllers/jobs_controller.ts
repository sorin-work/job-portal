import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import CompanyMember from '#models/company_member'
import { parseJobRef } from '#domain/job_ref'
import { serializeJobCard } from '#presenters/job_presenter'
import { hasFilters, parseJobSearch } from '#domain/job_search'
import { jobListMeta, jobMeta } from '#services/page_meta'
import { searchJobs } from '#services/job_search_service'
import Tag from '#models/tag'
import db from '@adonisjs/lucid/services/db'

export default class JobsController {
  async index({ inertia, request }: HttpContext) {
    const search = parseJobSearch(request.qs())
    const result = await searchJobs(search)
    const tag = search.tag ? await Tag.findBy('slug', search.tag) : null

    return inertia.render(
      'jobs/index',
      {
        search,
        tagName: tag?.name ?? null,
        jobs: result.all().map(serializeJobCard),
        meta: {
          total: result.total,
          currentPage: result.currentPage,
          lastPage: result.lastPage,
        },
      },
      { meta: jobListMeta(hasFilters(search), search.page) }
    )
  }

  async show({ inertia, params, response, auth }: HttpContext) {
    const ref = parseJobRef(params.ref)
    if (!ref) return response.notFound()

    const job = await Job.query().where('id', ref.id).preload('company').preload('tags').first()
    if (!job) return response.notFound()

    // Drafts, hidden adverts and adverts of suspended companies are visible
    // only to the company itself.
    if (job.status === 'draft' || job.hiddenAt || job.company.isSuspended) {
      const member = auth.user
        ? await CompanyMember.query()
            .where('user_id', auth.user.id)
            .where('company_id', job.companyId)
            .first()
        : null
      if (!member) return response.notFound()
    }

    if (ref.slug !== job.slug) {
      return response.redirect().status(301).toPath(job.path)
    }

    const viewer = auth.user?.isCandidate ? auth.user : null
    const saved = viewer
      ? !!(await db.from('saved_jobs').where({ user_id: viewer.id, job_id: job.id }).first())
      : false
    const application = viewer
      ? await db
          .from('applications')
          .where({ candidate_id: viewer.id, job_id: job.id })
          .select('id')
          .first()
      : null

    return inertia.render(
      'jobs/show',
      {
        job: {
          ...serializeJobCard(job),
          descriptionHtml: job.descriptionHtml,
          status: job.status,
          isOpen: job.isOpen,
          expiresAt: job.expiresAt?.toISO() ?? null,
          saved,
          applicationId: application?.id ?? null,
          company: {
            name: job.company.name,
            slug: job.company.slug,
            website: job.company.website,
            about: job.company.about,
            location: job.company.location,
          },
        },
      },
      { meta: jobMeta(job) }
    )
  }
}
