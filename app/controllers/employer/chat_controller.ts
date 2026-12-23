import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import Webhook from '#models/webhook'
import WebhookDelivery from '#models/webhook_delivery'
import { refusal } from '#controllers/employer/integrations_controller'
import type { AuditAction } from '#domain/audit'
import { shortAddress, type ChatEvent } from '#domain/chat'
import { DELIVERY_ERRORS, parseId } from '#domain/public_api'
import { audit } from '#services/audit'
import { openAddress, sealAddress, type ChatWebhook } from '#services/chat_service'
import { sendTest, switchOff, switchOn } from '#services/webhook_service'
import { chatValidator, newChatValidator } from '#validators/chat'

const SHOWN = 20

/**
 * The channels in Slack and Microsoft Teams that hear about applications. The
 * address of one is a secret, so it comes in as JSON, outside of the forms
 * whose fields are kept in the session after a mistake, and never goes out.
 */
export default class ChatController {
  async index(ctx: HttpContext) {
    const { inertia, response, membership, company, auth } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can see this page.')
    const chats = await this.#all(ctx).preload('job').orderBy('id')
    const jobs = await Job.query()
      .where('company_id', company.id)
      .whereNot('status', 'closed')
      .orderBy('title')
      .orderBy('id')
    const taken = new Set(chats.map(({ jobId }) => jobId))
    return inertia.render('employer/chat/index', {
      chats: chats.map((chat) => present(chat as ChatWebhook)),
      jobs: jobs.filter(({ id }) => !taken.has(id)).map(({ id, title }) => ({ id, title })),
      canAdd: auth.user!.isVerified && !company.isSuspended,
    })
  }

  async show(ctx: HttpContext) {
    const { inertia, response, membership, company, auth } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can see this page.')
    const chat = await this.#find(ctx)
    await chat.load('job')
    const deliveries = await WebhookDelivery.query()
      .where('webhook_id', chat.id)
      .orderBy('id', 'desc')
      .limit(SHOWN)
    return inertia.render('employer/chat/show', {
      chat: present(chat),
      deliveries: deliveries.map((delivery) => ({
        id: delivery.id,
        event: delivery.eventType,
        applicationId: delivery.data.application_id ?? null,
        state: delivery.state,
        attempts: delivery.attempts,
        status: delivery.responseStatus,
        error: delivery.error && DELIVERY_ERRORS[delivery.error],
        createdAt: delivery.createdAt.toISO(),
      })),
      canChange: auth.user!.isVerified && !company.isSuspended,
    })
  }

  async store(ctx: HttpContext) {
    const { request, response, company } = ctx
    const refused = refusal(ctx)
    if (refused) return response.forbidden({ message: refused })
    const { url: address, events, jobId = null } = await request.validateUsing(newChatValidator)
    const chat = await db.transaction(async (trx) => {
      await trx.from('companies').where('id', company.id).forUpdate().select('id')
      if (jobId) {
        await Job.query({ client: trx }).where({ id: jobId, company_id: company.id }).firstOrFail()
      }
      const existing = Webhook.query({ client: trx })
        .where('company_id', company.id)
        .whereNot('service', 'program')
      const there = await (
        jobId ? existing.where('job_id', jobId) : existing.whereNull('job_id')
      ).first()
      if (there) return null
      return Webhook.create(
        {
          companyId: company.id,
          jobId,
          events,
          service: address.service,
          ...sealAddress(address.url),
        },
        { client: trx }
      )
    })
    if (!chat) {
      return response.unprocessableEntity({
        message: jobId
          ? 'This advert has a channel already. Change that one.'
          : 'There is a channel for all adverts already. Change that one.',
      })
    }
    await this.#audit(ctx, 'company.chat_add', chat)
    return { id: chat.id }
  }

  async update(ctx: HttpContext) {
    const { request, response, session } = ctx
    const refused = refusal(ctx)
    if (refused) return response.forbidden({ message: refused })
    const chat = await this.#find(ctx)
    const { url: address, events } = await request.validateUsing(chatValidator)
    chat.merge({ events })
    if (address) {
      // What went wrong before went wrong somewhere else.
      chat.merge({
        service: address.service,
        ...sealAddress(address.url),
        failingSince: null,
        heldUntil: null,
        groupedUntil: null,
        // We switched it off because of the old one. An owner's own "off" stays.
        ...(chat.offReason === 'owner' ? {} : { offAt: null, offReason: null }),
      })
    }
    await chat.save()
    await this.#audit(ctx, 'company.chat_change', chat, { new_address: !!address })
    session.flash('success', 'Saved.')
    return { id: chat.id }
  }

  async on(ctx: HttpContext) {
    const { response, session } = ctx
    const refused = refusal(ctx)
    if (refused) return response.forbidden(refused)
    const chat = await this.#find(ctx)
    if (chat.offAt) {
      await switchOn(chat)
      await this.#audit(ctx, 'company.chat_on', chat)
      session.flash('success', 'It is on. What happened in between is not posted.')
    }
    return this.#back(ctx, chat)
  }

  async test(ctx: HttpContext) {
    const { response, session } = ctx
    const refused = refusal(ctx)
    if (refused) return response.forbidden(refused)
    const chat = await this.#find(ctx)
    if (chat.offAt) session.flash('error', 'Switch it on first.')
    else {
      await sendTest(chat)
      await this.#audit(ctx, 'company.chat_test', chat)
      session.flash('success', 'A test is on its way. Look into the channel.')
    }
    return this.#back(ctx, chat)
  }

  // Stopping is possible for a suspended company as well.

  async off(ctx: HttpContext) {
    const { response, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can do this.')
    const chat = await this.#find(ctx)
    if (!chat.offAt) {
      await switchOff(chat)
      await this.#audit(ctx, 'company.chat_off', chat)
      session.flash('success', 'It is off. Nothing is posted there.')
    }
    return this.#back(ctx, chat)
  }

  async destroy(ctx: HttpContext) {
    const { response, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can do this.')
    const chat = await this.#find(ctx)
    await chat.delete()
    await this.#audit(ctx, 'company.chat_delete', chat)
    session.flash('success', 'The channel is disconnected. What was posted there stays there.')
    return response.redirect().toPath('/employer/chat')
  }

  #back({ response }: HttpContext, chat: Webhook) {
    return response.redirect().toPath(`/employer/chat/${chat.id}`)
  }

  #all({ company }: HttpContext) {
    return Webhook.query().where('company_id', company.id).whereNot('service', 'program')
  }

  async #find(ctx: HttpContext) {
    const chat = await this.#all(ctx)
      .where('id', parseId(ctx.params.id) ?? 0)
      .firstOrFail()
    return chat as ChatWebhook
  }

  /** Not even the last characters of the address: the log outlives it. */
  #audit(ctx: HttpContext, action: AuditAction, chat: Webhook, meta: object = {}) {
    return audit(ctx, action, {
      companyId: ctx.company.id,
      subject: { type: 'webhook', id: chat.id },
      meta: { service: chat.service, advert: chat.jobId, ...meta },
    })
  }
}

/** For the pages. The address itself is not among it. */
function present(chat: ChatWebhook) {
  const address = openAddress(chat)
  return {
    id: chat.id,
    service: chat.service,
    /** Null when it cannot be read any more. */
    address: address && shortAddress(address),
    job: chat.job && { id: chat.job.id, title: chat.job.title },
    events: chat.events as ChatEvent[],
    off: chat.offReason,
    offAt: chat.offAt?.toISO() ?? null,
    failingSince: chat.failingSince?.toISO() ?? null,
  }
}
