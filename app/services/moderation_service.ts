import mail from '@adonisjs/mail/services/main'
import User from '#models/user'
import type Company from '#models/company'
import ModerationNotification, { type ModerationEvent } from '#mails/moderation_notification'

export async function notifyOwners(company: Company, event: ModerationEvent) {
  const owners = await User.query()
    .whereIn('id', (q) =>
      q
        .from('company_members')
        .where('company_id', company.id)
        .where('role', 'owner')
        .select('user_id')
    )
    .select('email')
  if (owners.length === 0) return
  await mail.sendLater(
    new ModerationNotification(
      owners.map((owner) => owner.email),
      company.name,
      event
    )
  )
}
