import type { HttpContext } from '@adonisjs/core/http'
import { companyCounts } from '#services/dashboard_service'

export default class DashboardController {
  async show({ inertia, company }: HttpContext) {
    return inertia.render('employer/dashboard', {
      company: { id: company.id, name: company.name, slug: company.slug },
      counts: await companyCounts(company.id),
    })
  }
}
