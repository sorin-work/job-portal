import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import { parsePage } from '#domain/paging'
import { parseShortlistPart } from '#domain/shortlist'
import { serializeShortlist } from '#presenters/shortlist_presenter'
import { shortlist } from '#services/shortlist_service'

/** The applicants of an advert next to people from the talent pool who fit it. */
export default class ShortlistController {
  async show({ inertia, params, request, company }: HttpContext) {
    const job = await Job.query()
      .where('company_id', company.id)
      .where('id', Number(params.id) || 0)
      .preload('tags')
      .firstOrFail()
    const part = parseShortlistPart(request.input('show'))
    const list = await shortlist(company, job, { part, page: parsePage(request.input('page')) })
    return inertia.render('employer/jobs/shortlist', {
      job: { id: job.id, title: job.title, status: job.status, hasSkills: job.tags.length > 0 },
      part,
      ...serializeShortlist(list),
    })
  }
}
