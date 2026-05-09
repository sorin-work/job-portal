import type { HttpContext } from '@adonisjs/core/http'
import hash from '@adonisjs/core/services/hash'
import { changePasswordValidator } from '#validators/auth'

export default class AccountController {
  async show({ inertia, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    return inertia.render('account/settings', {
      account: {
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        createdAt: user.createdAt.toISO(),
      },
    })
  }

  async changePassword({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(changePasswordValidator)
    if (!(await hash.verify(user.password, data.currentPassword))) {
      session.flashErrors({ currentPassword: 'That is not your current password.' })
      return response.redirect().back()
    }
    user.password = data.password
    await user.save()
    session.flash('success', 'Password changed.')
    return response.redirect().back()
  }
}
