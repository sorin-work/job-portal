import db from '@adonisjs/lucid/services/db'
import encryption from '@adonisjs/core/services/encryption'
import type Webhook from '#models/webhook'
import type WebhookDelivery from '#models/webhook_delivery'
import {
  CHAT_SERVICES,
  newsMessage,
  testMessage,
  type ChatEvent,
  type ChatNews,
  type ChatService,
} from '#domain/chat'
import { absoluteUrl } from '#services/links'

/**
 * Channels in Slack and Microsoft Teams: their addresses and what is written
 * there. When and how it is sent is the business of webhook_service.ts, as for
 * every webhook.
 */

const ADDRESS = 'chat_address'

/** The columns for an address. Whoever has it can write into the channel. */
export function sealAddress(url: string) {
  return { url: new URL(url).origin, secret: encryption.encrypt(url, undefined, ADDRESS) }
}

/** Null when the app key has changed. */
export function openAddress(webhook: Webhook): string | null {
  return encryption.decrypt<string>(webhook.secret, ADDRESS)
}

export type ChatWebhook = Webhook & { service: ChatService }
export const isChat = (webhook: Webhook): webhook is ChatWebhook =>
  Object.hasOwn(CHAT_SERVICES, webhook.service)

export function testBody(webhook: ChatWebhook): string {
  return JSON.stringify(testMessage(webhook.service, absoluteUrl(`/employer/chat/${webhook.id}`)))
}

/**
 * One message about all of these, as things are now. `gone` are the ones about
 * somebody who has deleted their account, or who applied before the form said
 * that an application can leave this site. `body` is null when nothing is left.
 */
export async function newsBody(webhook: ChatWebhook, deliveries: WebhookDelivery[]) {
  const rows = await db
    .from('applications')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .whereIn(
      'applications.id',
      deliveries.map(({ data }) => data.application_id)
    )
    .where('jobs.company_id', webhook.companyId)
    .where('applications.fetchable', true)
    .whereNull('applications.anonymised_at')
    .select('applications.id', 'applications.candidate_name', 'applications.status')
    .select('jobs.id as job_id', 'jobs.title')
  const applications = new Map(rows.map((row) => [row.id as number, row]))
  const about = (delivery: WebhookDelivery) => applications.get(delivery.data.application_id)

  const news = deliveries.filter(about).map((delivery): ChatNews => {
    const row = about(delivery)
    return {
      event: delivery.eventType as ChatEvent,
      name: row.candidate_name,
      advert: row.title,
      stage: row.status,
      url: absoluteUrl(`/employer/applications/${row.id}`),
    }
  })
  const adverts = new Set(rows.map((row) => row.job_id))
  const overview = adverts.size === 1 ? `/employer/jobs/${rows[0].job_id}/applicants` : '/employer'
  return {
    body: news.length
      ? JSON.stringify(newsMessage(webhook.service, news, absoluteUrl(overview)))
      : null,
    gone: deliveries.filter((delivery) => !about(delivery)),
  }
}
