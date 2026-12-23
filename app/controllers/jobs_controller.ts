import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import { fromSitePath, isFromSite } from '#domain/embedded_jobs'
import { parseJobRef } from '#domain/job_ref'
import { serializeJobCard } from '#presenters/job_presenter'
import { hasFilters, parseJobSearch } from '#domain/job_search'
import { jobListMeta, jobMeta } from '#services/page_meta'
import { searchJobs } from '#services/job_search_service'
import { identityProvider } from '#services/identity/registry'
import Tag from '#models/tag'
import { matchCandidate } from '#services/match_service'
import { askedOnAdvert } from '#services/asked_skills'
import db from '@adonisjs/lucid/services/db'
import { mayOpenAdvert } from '#services/company_people'
import { referralOnAdvert } from '#presenters/referral_presenter'

export default class JobsController {
  async index({ inertia, request }: HttpContext) {
    const search = parseJobSearch(request.qs())
    const result = await searchJobs(search)
    // Only a tag of an open advert has a page of its own. Others may be
    // skills from somebody's profile, which are nobody else's business.
    const tag = search.tag
      ? await Tag.query()
          .withScopes((scopes) => scopes.listed())
          .where('slug', search.tag)
          .first()
      : null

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
      { meta: jobListMeta(hasFilters(search), search.page, tag?.name) }
    )
  }

  async show(ctx: HttpContext) {
    const { inertia, params, request, response, auth } = ctx
    const ref = parseJobRef(params.ref)
    if (!ref) return response.notFound()

    const job = await Job.query().where('id', ref.id).preload('company').preload('tags').first()
    if (!job) return response.notFound()

    // Drafts, hidden adverts and adverts of suspended companies are visible
    // only to the people of the company who work on them.
    if (job.status === 'draft' || job.hiddenAt || job.company.isSuspended) {
      const mine = auth.user && (await mayOpenAdvert(auth.user, 'adverts.view', job))
      if (!mine) return response.notFound()
    }

    if (ref.slug !== job.slug) {
      const path = isFromSite(request.url(true)) ? fromSitePath(job.path) : job.path
      return response.redirect().status(301).toPath(path)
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

    const match = viewer && job.isOpen ? await matchCandidate(job, viewer.id) : null

    // A few open adverts sharing a tag or the seniority, from other
    // companies first. Cheap enough without a recommender.
    const tagIds = job.tags.map((tag) => tag.id)
    const similar = await Job.query()
      .withScopes((scopes) => scopes.listed())
      .whereNot('jobs.id', job.id)
      .where((q) => {
        if (tagIds.length) {
          q.whereExists((sub) =>
            sub
              .from('job_tags')
              .whereColumn('job_tags.job_id', 'jobs.id')
              .whereIn('job_tags.tag_id', tagIds)
          )
        } else {
          q.where('jobs.seniority', job.seniority)
        }
      })
      .preload('company')
      .preload('tags')
      .orderByRaw('(jobs.company_id = ?) asc', [job.companyId])
      .orderBy('jobs.published_at', 'desc')
      .limit(3)

    return inertia.render(
      'jobs/show',
      {
        job: {
          ...serializeJobCard(job),
          descriptionHtml: job.descriptionHtml,
          status: job.status,
          hidden: job.hiddenAt !== null,
          hiddenReason: job.hiddenReason,
          isOpen: job.isOpen,
          asksIdentity: job.asksIdentity && identityProvider() !== null,
          expiresAt: job.expiresAt?.toISO() ?? null,
          saved,
          applicationId: application?.id ?? null,
          skills: job.skills,
          match,
          // Not after applying: the company has a copy of the profile by then,
          // and nothing on this list could be changed for it any more.
          asked:
            viewer && match && !application ? await askedOnAdvert(job, match, viewer.id) : null,
          similar: similar.map(serializeJobCard),
          company: {
            name: job.company.name,
            slug: job.company.slug,
            isHouse: job.company.isHouse,
            website: job.company.website,
            about: job.company.about,
            location: job.company.location,
          },
        },
        referral: await referralOnAdvert(ctx, job),
      },
      { meta: jobMeta(job) }
    )
  }
}
