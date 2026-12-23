import type { HttpContext } from '@adonisjs/core/http'
import { parsePage } from '#domain/paging'
import { applicantsGiven } from '#presenters/interviewer_presenter'
import { referralsToDo } from '#presenters/referral_presenter'
import { companyCounts } from '#services/dashboard_service'

export default class DashboardController {
  async show({ inertia, request, company, membership, auth }: HttpContext) {
    const team = { company, membership }
    // Without adverts there is nothing to count, only people to talk to.
    if (!membership.may('adverts.view')) {
      return inertia.render('employer/given', {
        company: company.name,
        ...(await applicantsGiven(team, auth.user!, parsePage(request.input('page')))),
      })
    }
    return inertia.render('employer/dashboard', {
      company: { id: company.id, name: company.name, slug: company.slug },
      counts: await companyCounts(team),
      referrals: membership.may('rewards.manage') ? await referralsToDo(company.id) : null,
    })
  }
}
