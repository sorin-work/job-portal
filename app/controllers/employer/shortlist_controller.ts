import type { HttpContext } from '@adonisjs/core/http'
import { parsePage } from '#domain/paging'
import { parseShortlistPart } from '#domain/shortlist'
import { serializeShortlist } from '#presenters/shortlist_presenter'
import { shortlist } from '#services/shortlist_service'
import { findAdvert } from '#services/team_scope'

/** The applicants of an advert next to people from the talent pool who fit it. */
export default class ShortlistController {
  async show({ inertia, params, request, company, membership }: HttpContext) {
    const team = { company, membership }
    const job = await findAdvert(team, params.id)
    await job.load('tags')
    const part = parseShortlistPart(request.input('show'))
    const list = await shortlist(team, job, { part, page: parsePage(request.input('page')) })
    return inertia.render('employer/jobs/shortlist', {
      job: { id: job.id, title: job.title, status: job.status, hasSkills: job.tags.length > 0 },
      part,
      ...serializeShortlist(list),
    })
  }
}
