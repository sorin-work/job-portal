import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import OfferTemplate from '#models/offer_template'
import { audit } from '#services/audit'
import { OFFER_LIMITS } from '#domain/offer'
import { offerTemplateValidator } from '#validators/offer'

const LIST = '/employer/offer-templates'

/**
 * The texts a company starts its offers from. Everyone in the team uses
 * them; owners write them. A change touches no offer: those have a copy.
 */
export default class OfferTemplatesController {
  async index({ inertia, company, membership }: HttpContext) {
    const templates = await OfferTemplate.query().where('company_id', company.id).orderBy('name')
    return inertia.render('employer/offers/templates', {
      templates: templates.map(({ id, name, body }) => ({ id, name, body })),
      canManage: membership.isOwner,
    })
  }

  /** Creates one, or changes the one in the address. */
  async save(ctx: HttpContext) {
    const { request, response, params, company, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can change templates.')
    const existing = params.id ? await this.#find(company.id, params.id) : null

    // By hand, because the default puts the text into the session cookie.
    const [error, data] = await offerTemplateValidator.tryValidate(request.all())
    if (error) {
      const messages = error.messages as Array<{ field: string; message: string }>
      session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
      return response.redirect().toPath(LIST)
    }

    const template = await db.transaction(async (trx) => {
      if (existing) return existing.useTransaction(trx).merge(data).save()
      // Two people can add the last one at the same time.
      await trx.from('companies').where('id', company.id).forUpdate().select('id')
      const have = await OfferTemplate.query({ client: trx }).where('company_id', company.id)
      if (have.length >= OFFER_LIMITS.templates) return null
      return OfferTemplate.create({ companyId: company.id, ...data }, { client: trx })
    })
    if (!template) {
      session.flash('error', `A company can have ${OFFER_LIMITS.templates} templates at most.`)
      return response.redirect().toPath(LIST)
    }
    await audit(ctx, 'offer.template_save', {
      companyId: company.id,
      subject: { type: 'offer_template', id: template.id },
      meta: { name: template.name },
    })
    session.flash('success', 'Template saved. Offers that exist already keep their text.')
    return response.redirect().toPath(LIST)
  }

  async destroy(ctx: HttpContext) {
    const { response, params, company, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can change templates.')
    const template = await this.#find(company.id, params.id)
    await template.delete()
    await audit(ctx, 'offer.template_delete', {
      companyId: company.id,
      subject: { type: 'offer_template', id: template.id },
      meta: { name: template.name },
    })
    session.flash('success', 'Template deleted.')
    return response.redirect().toPath(LIST)
  }

  #find(companyId: number, id: unknown) {
    return OfferTemplate.query()
      .where('company_id', companyId)
      .where('id', Number(id) || 0)
      .firstOrFail()
  }
}
