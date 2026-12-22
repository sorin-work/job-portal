import type { HttpContext } from '@adonisjs/core/http'
import ContactRequest from '#models/contact_request'
import { parsePage } from '#domain/paging'
import { publicCandidate } from '#domain/talent'
import { serializeForCompany } from '#presenters/contact_request_presenter'
import { loadTalentSources, visibleTo } from '#services/talent_service'

/**
 * The people this company asked to talk, with the contact details of those
 * who said yes. Stays readable without an open advert.
 */
export default class ContactRequestsController {
  async index({ inertia, request, company }: HttpContext) {
    const result = await ContactRequest.query()
      .where('company_id', company.id)
      .preload('job')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .paginate(parsePage(request.input('page')), 50)
    const requests = result.all()

    // Only what a search would show the company today.
    const rows = await visibleTo(company).whereIn(
      'user_id',
      requests.map((other) => other.candidateId)
    )
    const now = new Date()
    const sources = await loadTalentSources(rows)
    const profiles = new Map(
      rows.map((row, index) => [row.userId, publicCandidate(sources[index], now)])
    )

    return inertia.render('employer/contact_requests', {
      requests: requests.map((other) =>
        serializeForCompany(other, profiles.get(other.candidateId) ?? null)
      ),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage },
    })
  }
}
