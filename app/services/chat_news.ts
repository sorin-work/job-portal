import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ChatEvent } from '#domain/chat'
import type { CompanyNews, NewsSubject } from '#services/company_news'
import { storeDeliveries } from '#services/webhook_service'

/** What a channel hears of. An interview that broke off is for the people who look after it. */
function eventOf(news: CompanyNews): ChatEvent | null {
  if (news.what === 'application_received') return 'application.received'
  return news.event === 'finished' ? 'interview.finished' : null
}

/**
 * Posts news in the channel of the company, in the transaction of what
 * happened. The one of the advert hears of it, and otherwise the one for all
 * adverts. One that is off still counts: what was meant for a small channel
 * must not turn up in a big one.
 */
export async function tellChannels(
  news: CompanyNews,
  { applicationId, job }: NewsSubject,
  trx: TransactionClientContract
) {
  const event = eventOf(news)
  if (!event) return
  const { rows } = await trx.rawQuery(
    // Locked against being deleted, or the application would fail with it.
    `SELECT applications.id AS application_id, applications.job_id, webhooks.company_id,
            webhooks.id AS webhook_id, webhooks.events, webhooks.off_at, companies.suspended_at
     FROM webhooks
     JOIN companies ON companies.id = webhooks.company_id
     JOIN applications ON applications.id = :application
     WHERE webhooks.company_id = :company AND webhooks.service <> 'program'
       AND (webhooks.job_id = :job OR webhooks.job_id IS NULL)
       AND applications.fetchable
     ORDER BY webhooks.job_id NULLS LAST
     LIMIT 1
     FOR KEY SHARE OF webhooks`,
    { application: applicationId, company: job.companyId, job: job.id } as any
  )
  const [chat] = rows
  if (!chat || chat.off_at || !chat.events.includes(event)) return
  await storeDeliveries(event, [chat], trx)
}
