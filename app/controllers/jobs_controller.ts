import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import CompanyMember from '#models/company_member'
import { parseJobRef } from '#domain/job_ref'
import { hasFilters, parseJobSearch } from '#domain/job_search'
import { jobListMeta, jobMeta } from '#services/page_meta'
import { searchJobs } from '#services/job_search_service'
import Tag from '#models/tag'

export function serializeJobCard(job: Job) {
  return {
    id: job.id,
    title: job.title,
    path: job.path,
    company: { name: job.company.name, slug: job.company.slug },
    location: job.location,
    remotePolicy: job.remotePolicy,
    employmentType: job.employmentType,
    seniority: job.seniority,
    salary: job.salaryText,
    tags: job.tags?.map((tag) => tag.name) ?? [],
    publishedAt: job.publishedAt?.toISO() ?? null,
  }
}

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

    // Drafts are visible only to the company, as a preview.
    if (job.status === 'draft' || job.company.isSuspended) {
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

    return inertia.render(
      'jobs/show',
      {
        job: {
          ...serializeJobCard(job),
          descriptionHtml: job.descriptionHtml,
          status: job.status,
          isOpen: job.isOpen,
          expiresAt: job.expiresAt?.toISO() ?? null,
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
