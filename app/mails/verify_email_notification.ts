import User from '#models/user'
import { emailVerificationUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export default class VerifyEmailNotification extends QueuedMail {
  readonly queueName = 'verify_email'
  subject = 'Confirm your email address'

  constructor(private user: User) {
    super()
  }

  get userId() {
    return this.user.id
  }

  toQueue() {
    return { userId: this.user.id }
  }

  static async fromQueue({ userId }: { userId: number }) {
    const user = await User.find(userId)
    return user && !user.isVerified ? new VerifyEmailNotification(user) : null
  }

  prepare() {
    const url = emailVerificationUrl(this.user)
    this.message
      .to(this.user.email)
      .htmlView('emails/verify_email', { user: this.user, url })
      .textView('emails/verify_email_text', { user: this.user, url })
  }
}
