import type { HttpContext } from '@adonisjs/core/http'
import { LABEL_LIMITS } from '#domain/labels'
import { parsePage } from '#domain/paging'
import { audit } from '#services/audit'
import {
  LabelRefused,
  countedLabels,
  deleteLabel,
  findLabel,
  mergeLabels,
  parsePeopleFilter,
  peopleWith,
  renameLabel,
} from '#services/label_service'
import { labelValidator, mergeValidator } from '#validators/label'

const LIST = '/employer/labels'

/** At the box with the name, which keeps what was typed, or above the page. */
export function tellRefusal(session: HttpContext['session'], { message, field }: LabelRefused) {
  if (field) session.flashErrors({ [field]: message })
  else session.flash('error', message)
}

/**
 * The labels of the company, and everybody who has one of them, across
 * adverts. The log has the names of labels and never who had one: it keeps its
 * rows after an account is deleted.
 */
export default class LabelsController {
  async index({ inertia, company, membership }: HttpContext) {
    return inertia.render('employer/labels/index', {
      labels: await countedLabels({ company, membership }),
      limit: LABEL_LIMITS.perCompany,
    })
  }

  async show({ inertia, params, request, company, membership }: HttpContext) {
    const team = { company, membership }
    const { id, name } = await findLabel(team, params.id)
    const filter = parsePeopleFilter(request.qs())
    const { people, adverts, total, ...meta } = await peopleWith(
      team,
      id,
      filter,
      parsePage(request.input('page'))
    )
    return inertia.render('employer/labels/show', {
      label: { id, name },
      filter,
      adverts,
      total,
      meta,
      people,
    })
  }

  async update(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const { id } = await findLabel(ctx, params.id)
    const { name } = await request.validateUsing(labelValidator)
    return this.#change(ctx, async () => {
      const { label, before } = await renameLabel(company, id, name)
      if (label.name !== before) {
        await audit(ctx, 'label.rename', {
          companyId: company.id,
          subject: { type: 'label', id },
          meta: { from: before, to: label.name },
        })
      }
      session.flash('success', `The label is called "${label.name}" now.`)
      return response.redirect().back()
    })
  }

  async merge(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const { id } = await findLabel(ctx, params.id)
    const { into } = await request.validateUsing(mergeValidator)
    return this.#change(ctx, async () => {
      const { label, target } = await mergeLabels(company, id, into)
      await audit(ctx, 'label.merge', {
        companyId: company.id,
        subject: { type: 'label', id: target.id },
        meta: { from: label.name, into: target.name },
      })
      session.flash('success', `Everybody with "${label.name}" has "${target.name}" now.`)
      return response.redirect().toPath(LIST)
    })
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, session } = ctx
    const { id } = await findLabel(ctx, params.id)
    const label = await deleteLabel(company, id)
    await audit(ctx, 'label.delete', {
      companyId: company.id,
      subject: { type: 'label', id },
      meta: { name: label.name },
    })
    session.flash('success', `The label "${label.name}" is deleted.`)
    return response.redirect().toPath(LIST)
  }

  async #change({ response, session }: HttpContext, work: () => Promise<unknown>) {
    try {
      return await work()
    } catch (error) {
      if (!(error instanceof LabelRefused)) throw error
      tellRefusal(session, error)
      return response.redirect().back()
    }
  }
}
