import type User from '#models/user'
import UserToken from '#models/user_token'
import { absoluteUrl } from '#services/links'
import { QueuedMail, seal, unseal } from '#services/mail_queue'

export default class PasswordResetNotification extends QueuedMail {
  readonly queueName = 'password_reset'
  subject = 'Reset your password'

  constructor(
    private user: User,
    private token: string
  ) {
    super()
  }

  get userId() {
    return this.user.id
  }

  toQueue() {
    return { token: seal(this.token) }
  }

  static async fromQueue(data: { token: string }) {
    const token = unseal(data.token)
    // Used, or too old by now: a dead link helps nobody.
    const usable = token ? await UserToken.findUsable(token, 'password_reset') : null
    return token && usable ? new PasswordResetNotification(usable.user, token) : null
  }

  prepare() {
    const url = absoluteUrl(`/reset-password/${encodeURIComponent(this.token)}`)
    this.message
      .to(this.user.email)
      .htmlView('emails/password_reset', { user: this.user, url })
      .textView('emails/password_reset_text', { user: this.user, url })
  }
}
