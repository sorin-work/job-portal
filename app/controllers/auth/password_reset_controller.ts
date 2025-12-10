import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import UserToken from '#models/user_token'
import PasswordResetNotification from '#mails/password_reset_notification'
import { forgotPasswordValidator, resetPasswordValidator } from '#validators/auth'

export default class PasswordResetController {
  async create({ inertia }: HttpContext) {
    return inertia.render('auth/forgot_password')
  }

  /**
   * Answers the same way whether or not the address has an account.
   */
  async store({ request, response, session }: HttpContext) {
    const { email } = await request.validateUsing(forgotPasswordValidator)
    const user = await User.findBy('email', email)

    if (user) {
      const token = await UserToken.issue(user, 'password_reset', 60)
      await mail.sendLater(new PasswordResetNotification(user, token))
    }

    session.flash(
      'success',
      `If ${email} has an account, a link to reset the password is on its way.`
    )
    return response.redirect('/login')
  }

  async edit({ inertia, params, response, session }: HttpContext) {
    const token = await UserToken.findUsable(params.token, 'password_reset')
    if (!token) {
      session.flash('error', 'That reset link has expired or was used already. Ask for a new one.')
      return response.redirect('/forgot-password')
    }
    return inertia.render('auth/reset_password', { token: params.token })
  }

  async update({ request, response, session }: HttpContext) {
    const data = await request.validateUsing(resetPasswordValidator)
    const token = await UserToken.findUsable(data.token, 'password_reset')
    if (!token) {
      session.flash('error', 'That reset link has expired or was used already. Ask for a new one.')
      return response.redirect('/forgot-password')
    }

    await db.transaction(async (trx) => {
      const user = token.user
      user.useTransaction(trx)
      user.password = data.password
      // Following the link proves the address works.
      user.emailVerifiedAt ??= DateTime.now()
      await user.save()

      await UserToken.query({ client: trx })
        .where('user_id', user.id)
        .where('kind', 'password_reset')
        .whereNull('used_at')
        .update({ used_at: DateTime.now().toSQL() })
    })

    session.flash('success', 'Your password is changed. Sign in with the new one.')
    return response.redirect('/login')
  }
}
