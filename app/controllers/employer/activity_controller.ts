import type { HttpContext } from '@adonisjs/core/http'
import { parsePage } from '#domain/paging'
import { serializeAudit } from '#presenters/audit_presenter'
import { activityOf } from '#services/team_activity'

/**
 * What the team did in this company, newest first. Nobody can change it.
 */
export default class ActivityController {
  async index({ inertia, request, company, membership }: HttpContext) {
    const page = parsePage(request.input('page'))
    const result = await activityOf({ company, membership })
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .paginate(page, 50)

    return inertia.render('employer/activity', {
      entries: result.all().map(serializeAudit),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage },
      isPart: membership.reach !== 'company',
    })
  }
}
