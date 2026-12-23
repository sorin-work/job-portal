import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Webhook from '#models/webhook'
import WebhookDelivery from '#models/webhook_delivery'
import { refusal } from '#controllers/employer/integrations_controller'
import type { AuditAction } from '#domain/audit'
import { parsePage } from '#domain/paging'
import { DELIVERY_ERRORS, WEBHOOKS_MAX, parseId } from '#domain/public_api'
import { audit } from '#services/audit'
import {
  changeSecret,
  makeSecret,
  sendAgain,
  sendTest,
  switchOff,
  switchOn,
} from '#services/webhook_service'
import { webhookValidator } from '#validators/public_api'

const PER_PAGE = 25

/** The addresses a company wants to be told at, and what was sent there. */
export default class WebhooksController {
  async show(ctx: HttpContext) {
    const { inertia, request, response, membership, company, auth } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can see this page.')
    const webhook = await this.#find(ctx)
    const deliveries = await WebhookDelivery.query()
      .where('webhook_id', webhook.id)
      .orderBy('id', 'desc')
      .paginate(parsePage(request.input('page')), PER_PAGE)
    return inertia.render('employer/integrations/webhook', {
      webhook: {
        id: webhook.id,
        url: webhook.url,
        events: webhook.events,
        off: webhook.offReason,
        offAt: webhook.offAt?.toISO() ?? null,
        failingSince: webhook.failingSince?.toISO() ?? null,
      },
      deliveries: deliveries.all().map((delivery) => ({
        id: delivery.id,
        event: delivery.eventType,
        eventId: delivery.eventId,
        applicationId: delivery.data.application_id ?? null,
        state: delivery.state,
        attempts: delivery.attempts,
        status: delivery.responseStatus,
        error: delivery.error && DELIVERY_ERRORS[delivery.error],
        durationMs: delivery.durationMs,
        createdAt: delivery.createdAt.toISO(),
        lastAttemptAt: delivery.lastAttemptAt?.toISO() ?? null,
      })),
      meta: { currentPage: deliveries.currentPage, lastPage: deliveries.lastPage },
      canChange: auth.user!.isVerified && !company.isSuspended,
    })
  }

  /** JSON for the same reason as with a token: the secret is shown once. */
  async store(ctx: HttpContext) {
    const { request, response, company } = ctx
    const refused = refusal(ctx)
    if (refused) return response.forbidden({ message: refused })
    const data = await request.validateUsing(webhookValidator)
    const { secret, sealed } = makeSecret()
    const webhook = await db.transaction(async (trx) => {
      await trx.from('companies').where('id', company.id).forUpdate().select('id')
      const existing = await Webhook.query({ client: trx }).where({
        company_id: company.id,
        service: 'program',
      })
      if (existing.length >= WEBHOOKS_MAX) return null
      return Webhook.create({ companyId: company.id, ...data, secret: sealed }, { client: trx })
    })
    if (!webhook) {
      return response.unprocessableEntity({
        message: `There can be ${WEBHOOKS_MAX} webhooks. Delete one first.`,
      })
    }
    await this.#audit(ctx, 'company.webhook_create', webhook)
    response.header('cache-control', 'no-store')
    return { id: webhook.id, secret }
  }

  async update(ctx: HttpContext) {
    const { request, session } = ctx
    return this.#change(ctx, async (webhook) => {
      const data = await request.validateUsing(webhookValidator)
      // What went wrong before went wrong somewhere else.
      const moved = data.url !== webhook.url ? { failingSince: null, heldUntil: null } : {}
      await webhook.merge({ ...data, ...moved }).save()
      await this.#audit(ctx, 'company.webhook_update', webhook)
      session.flash('success', 'The webhook is saved.')
    })
  }

  async on(ctx: HttpContext) {
    return this.#change(ctx, async (webhook) => {
      if (!webhook.offAt) return
      await switchOn(webhook)
      await this.#audit(ctx, 'company.webhook_on', webhook)
      ctx.session.flash(
        'success',
        'The webhook is on. Of what happened in between only deletions are sent.'
      )
    })
  }

  async newSecret(ctx: HttpContext) {
    const { response } = ctx
    const refused = refusal(ctx)
    if (refused) return response.forbidden({ message: refused })
    const webhook = await this.#find(ctx)
    const secret = await changeSecret(webhook)
    await this.#audit(ctx, 'company.webhook_secret', webhook)
    response.header('cache-control', 'no-store')
    return { secret }
  }

  async test(ctx: HttpContext) {
    return this.#change(ctx, async (webhook) => {
      if (webhook.offAt) return ctx.session.flash('error', 'Switch the webhook on first.')
      await sendTest(webhook)
      await this.#audit(ctx, 'company.webhook_send', webhook, { event: 'webhook.test' })
      ctx.session.flash('success', 'A test is on its way. The log shows how it goes.')
    })
  }

  async again(ctx: HttpContext) {
    return this.#change(ctx, async (webhook) => {
      const delivery = await WebhookDelivery.query()
        .where('webhook_id', webhook.id)
        .where('id', parseId(ctx.params.delivery) ?? 0)
        .firstOrFail()
      if (webhook.offAt) return ctx.session.flash('error', 'Switch the webhook on first.')
      await sendAgain(delivery)
      await this.#audit(ctx, 'company.webhook_send', webhook, { event: delivery.eventType })
      ctx.session.flash('success', 'It is sent again. The log shows how it goes.')
    })
  }

  // Stopping is possible for a suspended company as well.

  async off(ctx: HttpContext) {
    const { response, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can do this.')
    const webhook = await this.#find(ctx)
    if (!webhook.offAt) {
      await switchOff(webhook)
      await this.#audit(ctx, 'company.webhook_off', webhook)
      session.flash('success', 'The webhook is off. Nothing is sent to it.')
    }
    return response.redirect().toPath(`/employer/api/webhooks/${webhook.id}`)
  }

  async destroy(ctx: HttpContext) {
    const { response, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can do this.')
    const webhook = await this.#find(ctx)
    await webhook.delete()
    await this.#audit(ctx, 'company.webhook_delete', webhook)
    session.flash('success', 'The webhook and its log are deleted.')
    return response.redirect().toPath('/employer/api')
  }

  async #change(ctx: HttpContext, work: (webhook: Webhook) => Promise<unknown>) {
    const refused = refusal(ctx)
    if (refused) return ctx.response.forbidden(refused)
    const webhook = await this.#find(ctx)
    await work(webhook)
    return ctx.response.redirect().toPath(`/employer/api/webhooks/${webhook.id}`)
  }

  #find({ company, params }: HttpContext) {
    return Webhook.query()
      .where({ company_id: company.id, service: 'program' })
      .where('id', parseId(params.id) ?? 0)
      .firstOrFail()
  }

  /** Only the server: there may be a password in the rest of the address. */
  #audit(ctx: HttpContext, action: AuditAction, webhook: Webhook, meta: object = {}) {
    return audit(ctx, action, {
      companyId: ctx.company.id,
      subject: { type: 'webhook', id: webhook.id },
      meta: { server: new URL(webhook.url).host, ...meta },
    })
  }
}
