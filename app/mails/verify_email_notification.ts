import { BaseMail } from '@adonisjs/mail'
import type User from '#models/user'
import { emailVerificationUrl } from '#services/links'

export default class VerifyEmailNotification extends BaseMail {
  subject = 'Confirm your email address'

  constructor(private user: User) {
    super()
  }

  prepare() {
    const url = emailVerificationUrl(this.user)
    this.message
      .to(this.user.email)
      .htmlView('emails/verify_email', { user: this.user, url })
      .textView('emails/verify_email_text', { user: this.user, url })
  }
}
