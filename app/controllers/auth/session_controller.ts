import type { HttpContext } from '@adonisjs/core/http'
import { errors } from '@adonisjs/auth'
import User from '#models/user'
import { loginValidator } from '#validators/auth'
import { safeRedirectPath } from '#domain/redirects'

export default class SessionController {
  async create({ inertia }: HttpContext) {
    return inertia.render('auth/login')
  }

  async store({ request, response, auth, session }: HttpContext) {
    const { email, password } = await request.validateUsing(loginValidator)

    try {
      const user = await User.verifyCredentials(email, password)
      await auth.use('web').login(user)
    } catch (error) {
      if (error instanceof errors.E_INVALID_CREDENTIALS) {
        session.flashExcept(['password'])
        session.flashErrors({ email: 'The email or password is not right.' })
        return response.redirect().back()
      }
      throw error
    }

    return response.redirect().toPath(safeRedirectPath(request.input('next')))
  }

  async destroy({ response, auth, session }: HttpContext) {
    await auth.use('web').logout()
    session.flash('success', 'You are signed out.')
    return response.redirect('/')
  }
}
