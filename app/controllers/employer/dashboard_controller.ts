import type { HttpContext } from '@adonisjs/core/http'

export default class DashboardController {
  async show({ inertia, company }: HttpContext) {
    return inertia.render('employer/dashboard', {
      company: { id: company.id, name: company.name, slug: company.slug },
    })
  }
}
