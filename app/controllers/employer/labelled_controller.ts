import type { HttpContext } from '@adonisjs/core/http'
import { tellRefusal } from '#controllers/employer/labels_controller'
import { audit } from '#services/audit'
import {
  LabelRefused,
  labelByName,
  labelledContacts,
  putLabel,
  takeLabelOff,
  type People,
} from '#services/label_service'
import { applicantsOf, findAdvert, findApplication } from '#services/team_scope'
import { labelManyValidator, labelValidator } from '#validators/label'

/**
 * Putting labels on people and taking them off. This is not in the activity
 * log: what a label says is an opinion about somebody, and the log would keep
 * it after they deleted their account. Who put one on is stored with it instead
 * and goes with it.
 */
export default class LabelledController {
  async applicant(ctx: HttpContext) {
    const { id } = await findApplication(ctx, ctx.params.id)
    return this.#put(ctx, { applications: [id] })
  }

  async offApplicant(ctx: HttpContext) {
    const { id } = await findApplication(ctx, ctx.params.id)
    await takeLabelOff(ctx, Number(ctx.params.label), { applications: [id] })
    return ctx.response.redirect().back()
  }

  async contact(ctx: HttpContext) {
    return this.#put(ctx, { applications: [], contacts: [await this.#contact(ctx)] })
  }

  async offContact(ctx: HttpContext) {
    const people = { applications: [], contacts: [await this.#contact(ctx)] }
    await takeLabelOff(ctx, Number(ctx.params.label), people)
    return ctx.response.redirect().back()
  }

  /** Several ticked applicants of one advert. */
  async many(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const job = await findAdvert(ctx, params.id)
    const data = await request.validateUsing(labelManyValidator)
    // Ids of another advert are left out like ids that never were.
    const here = await applicantsOf(ctx)
      .where('applications.job_id', job.id)
      .whereIn('applications.id', data.people)
      .select('applications.id')
    const people = { applications: here.map(({ id }) => id) }
    const unknown = new Set(data.people).size - here.length
    if (!data.off) return this.#put(ctx, people, data.name, unknown)

    const label = await labelByName(ctx, data.name)
    const taken = label ? await takeLabelOff(ctx, label.id, people) : 0
    if (taken) {
      session.flash('success', `"${label!.name}" is taken off ${applicants(taken)}.`)
    } else session.flash('error', `None of them has the label "${data.name}".`)
    return response.redirect().back()
  }

  async #put(ctx: HttpContext, people: People, typed?: string, unknown = 0) {
    const { request, response, session, auth, company } = ctx
    const { name } =
      typed === undefined ? await request.validateUsing(labelValidator) : { name: typed }
    try {
      const { label, isNew, found, leftOut } = await putLabel(ctx, auth.user!, name, people)
      if (isNew) {
        await audit(ctx, 'label.create', {
          companyId: company.id,
          subject: { type: 'label', id: label.id },
          meta: { name: label.name },
        })
      }
      if (typed) {
        const out = leftOut + unknown
        session.flash(
          'success',
          `${applicants(found)} ${found === 1 ? 'has' : 'have'} the label "${label.name}" now.` +
            (out ? ` ${out} could not get it: withdrawn applications have no labels.` : '')
        )
      }
    } catch (error) {
      if (!(error instanceof LabelRefused)) throw error
      tellRefusal(session, error)
    }
    return response.redirect().back()
  }

  /** 404 for somebody who has no name for this company, or none any more. */
  async #contact(ctx: HttpContext) {
    const { id } = await labelledContacts(ctx)
      .where('contact_requests.id', Number(ctx.params.id) || 0)
      .firstOrFail()
    return id
  }
}

const applicants = (count: number) => (count === 1 ? '1 applicant' : `${count} applicants`)
