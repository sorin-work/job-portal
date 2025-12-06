import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import User from '#models/user'
import VerifyEmailNotification from '#mails/verify_email_notification'

export default class EmailVerificationController {
  async notice({ inertia, auth, response }: HttpContext) {
    const user = auth.getUserOrFail()
    if (user.isVerified) {
      return response.redirect('/')
    }
    return inertia.render('auth/verify_notice', { email: user.email })
  }

  async verify({ request, params, response, session, auth }: HttpContext) {
    const user = await User.find(params.id)

    if (!request.hasValidSignature() || !user || user.email !== request.qs().email) {
      session.flash(
        'error',
        'That confirmation link is not valid any more. Sign in and ask for a new one.'
      )
      return response.redirect('/login')
    }

    if (!user.isVerified) {
      user.emailVerifiedAt = DateTime.now()
      await user.save()
    }

    session.flash('success', 'Thanks, your email address is confirmed.')
    return response.redirect(auth.user ? '/' : '/login')
  }

  async resend({ auth, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    if (!user.isVerified) {
      await mail.sendLater(new VerifyEmailNotification(user))
    }
    session.flash('success', `We sent a new link to ${user.email}.`)
    return response.redirect().back()
  }
}
