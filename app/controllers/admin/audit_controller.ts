import type { HttpContext } from '@adonisjs/core/http'
import { parsePage } from '#domain/paging'
import AuditLog from '#models/audit_log'
import { serializeAudit } from '#presenters/audit_presenter'
import { AUDIT_ACTIONS } from '#domain/audit'
import { escapeLike } from '#services/job_search_service'

export default class AdminAuditController {
  async index({ inertia, request }: HttpContext) {
    const page = parsePage(request.input('page'))
    const action = String(request.input('action', ''))
    const actor = String(request.input('actor', '')).trim().slice(0, 254)
    const companyId = Number(request.input('company')) || null

    const query = AuditLog.query().orderBy('created_at', 'desc').orderBy('id', 'desc')
    if (action in AUDIT_ACTIONS) query.where('action', action)
    if (actor) query.whereRaw("actor_email ILIKE ? ESCAPE '\\'", [`%${escapeLike(actor)}%`])
    if (companyId) query.where('company_id', companyId)
    const result = await query.paginate(page, 50)

    return inertia.render('admin/audit', {
      filters: { action: action in AUDIT_ACTIONS ? action : '', actor, company: companyId },
      actions: Object.keys(AUDIT_ACTIONS),
      entries: result.all().map(serializeAudit),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage, total: result.total },
    })
  }
}
