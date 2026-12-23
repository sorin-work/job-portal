import mail from '@adonisjs/mail/services/main'
import { mailAddressesOf } from '#services/company_people'
import type Company from '#models/company'
import type Job from '#models/job'
import ModerationNotification, { type ModerationEvent } from '#mails/moderation_notification'

/**
 * For the audit log: a moderator decided about an advert of the house
 * company, so about their own side. Needs the company loaded.
 */
export function ownAdvert(job: Job) {
  return job.company.isHouse ? { ownAdvert: true } : {}
}

export async function notifyOwners(company: Company, event: ModerationEvent) {
  const owners = await mailAddressesOf(company.id, 'adverts', 'company', {
    needs: 'company.update',
  })
  if (owners.length === 0) return
  await mail.sendLater(new ModerationNotification(owners, company, event))
}
