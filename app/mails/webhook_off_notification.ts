import Webhook from '#models/webhook'
import { ownersOf } from '#mails/llm_budget_notification'
import { CHAT_SERVICES } from '#domain/chat'
import { WEBHOOK_OFF_AFTER_DAYS } from '#domain/public_api'
import { isChat } from '#services/chat_service'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

/**
 * Tells the owners that nothing is sent to one of their addresses any more: a
 * program of theirs, or a channel in Slack or Microsoft Teams.
 */
export default class WebhookOffNotification extends QueuedMail {
  readonly queueName = 'webhook_off'
  subject = 'A webhook of your company was switched off'

  constructor(
    private to: string[],
    private webhook: Webhook
  ) {
    super()
    if (isChat(webhook)) {
      this.subject = `Messages to ${CHAT_SERVICES[webhook.service]} were switched off`
    }
  }

  toQueue() {
    return { webhookId: this.webhook.id }
  }

  static async fromQueue({ webhookId }: { webhookId: number }) {
    const webhook = await Webhook.find(webhookId)
    // Deleted, or on again by now.
    if (!webhook?.offAt) return null
    const owners = await ownersOf(webhook.companyId)
    return owners.length ? new WebhookOffNotification(owners, webhook) : null
  }

  prepare() {
    const { webhook } = this
    const chat = isChat(webhook)
    const data = {
      chat: chat ? CHAT_SERVICES[webhook.service] : null,
      gone: webhook.offReason === 'gone',
      // Not the whole address: some have a password in them.
      host: new URL(webhook.url).host,
      days: WEBHOOK_OFF_AFTER_DAYS,
      url: absoluteUrl(`/employer/${chat ? 'chat' : 'api/webhooks'}/${webhook.id}`),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/webhook_off', data)
      .textView('emails/webhook_off_text', data)
  }
}
