import { BaseMail } from '@adonisjs/mail'
import type User from '#models/user'
import { absoluteUrl } from '#services/links'

export default class PasswordResetNotification extends BaseMail {
  subject = 'Reset your password'

  constructor(
    private user: User,
    private token: string
  ) {
    super()
  }

  prepare() {
    const url = absoluteUrl(`/reset-password/${encodeURIComponent(this.token)}`)
    this.message
      .to(this.user.email)
      .htmlView('emails/password_reset', { user: this.user, url })
      .textView('emails/password_reset_text', { user: this.user, url })
  }
}
