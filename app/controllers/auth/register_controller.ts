import type { HttpContext } from '@adonisjs/core/http'
import User from '#models/user'
import { registerValidator } from '#validators/auth'

export default class RegisterController {
  async show({ inertia, request }: HttpContext) {
    const accountType = request.input('as') === 'employer' ? 'employer' : 'candidate'
    return inertia.render('auth/register', { accountType })
  }

  async store({ request, response, auth, session }: HttpContext) {
    const data = await request.validateUsing(registerValidator)

    const user = await User.create({
      fullName: data.fullName,
      email: data.email,
      password: data.password,
      role: data.accountType,
    })

    await auth.use('web').login(user)
    session.flash('success', 'Your account is ready.')
    return response.redirect('/')
  }
}
