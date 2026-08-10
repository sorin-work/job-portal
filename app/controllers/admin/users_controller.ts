import type { HttpContext } from '@adonisjs/core/http'
import User from '#models/user'
import { parsePage } from '#domain/paging'
import { escapeLike } from '#services/job_search_service'

/**
 * A read-only list of accounts for admins: who exists, with which role and
 * whether the address is confirmed. Changing accounts is not done here.
 */
export default class AdminUsersController {
  async index({ inertia, request }: HttpContext) {
    const q = String(request.input('q', '')).trim().slice(0, 100)
    const role = ['candidate', 'employer', 'admin'].includes(request.input('role'))
      ? (request.input('role') as string)
      : ''
    const query = User.query().orderBy('created_at', 'desc')
    if (q) {
      query.where((sub) =>
        sub
          .whereRaw("email ILIKE ? ESCAPE '\\'", [`%${escapeLike(q)}%`])
          .orWhereRaw("full_name ILIKE ? ESCAPE '\\'", [`%${escapeLike(q)}%`])
      )
    }
    if (role) query.where('role', role)
    const result = await query.paginate(parsePage(request.input('page')), 50)

    return inertia.render('admin/users', {
      filters: { q, role },
      users: result.all().map((user) => ({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        verified: user.isVerified,
        createdAt: user.createdAt.toISO(),
      })),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage, total: result.total },
    })
  }
}
