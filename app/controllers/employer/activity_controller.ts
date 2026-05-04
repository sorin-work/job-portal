import type { HttpContext } from '@adonisjs/core/http'
import AuditLog from '#models/audit_log'
import { serializeAudit } from '#presenters/audit_presenter'

/**
 * What the team did in this company, newest first. Every member can read
 * it; nobody can change it.
 */
export default class ActivityController {
  async index({ inertia, request, company }: HttpContext) {
    const page = Math.max(1, Number(request.input('page')) || 1)
    const result = await AuditLog.query()
      .where('company_id', company.id)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .paginate(page, 50)

    return inertia.render('employer/activity', {
      entries: result.all().map(serializeAudit),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage },
    })
  }
}
