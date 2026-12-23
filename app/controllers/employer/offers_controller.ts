import type { HttpContext } from '@adonisjs/core/http'
import type Application from '#models/application'
import type Offer from '#models/offer'
import OfferTemplate from '#models/offer_template'
import { findApplication } from '#controllers/employer/applicants_controller'
import { audit } from '#services/audit'
import {
  OfferRefused,
  callOffOffer,
  deleteDraft,
  findForCompany,
  offersOf,
  saveDraft,
  sendOffer,
  stateOf,
  withdrawOffer,
} from '#services/offer_service'
import { offerPageForEmployer, printedOffer } from '#presenters/offer_presenter'
import { calendarDate } from '#domain/availability'
import {
  OFFER_VALID_DAYS,
  addDays,
  formatAmount,
  termsProblems,
  type OfferKind,
} from '#domain/offer'
import { offerDraftValidator, toDraft } from '#validators/offer'

/**
 * The company's side of offers. Everyone in the team can write a draft and
 * read what was sent. Sending, withdrawing and calling off bind the
 * company, so only its owners do that.
 */
export default class OffersController {
  /** The form: the draft of this application, or a new one filled in as far as we know. */
  async edit({ inertia, params, company }: HttpContext) {
    const application = await findApplication(company.id, params.id)
    await application.job.load('company')
    const offers = await offersOf(application.id)
    const templates = await OfferTemplate.query().where('company_id', company.id).orderBy('name')
    const draft = offers.find((offer) => offer.status === 'draft')
    return inertia.render('employer/offers/form', {
      application: {
        id: application.id,
        name: application.candidateName,
        job: application.job.title,
      },
      draftId: draft?.id ?? null,
      values: draft
        ? valuesOf(draft)
        : offers[0]
          ? { ...valuesOf(offers[0]), validUntil: suggestedEnd() }
          : suggested(application),
      isOut: offers.some((offer) => stateOf(offer, application) === 'open'),
      templates: templates.map(({ id, name, body }) => ({ id, name, body })),
    })
  }

  async save(ctx: HttpContext) {
    const { request, response, params, company, auth, session } = ctx
    const application = await findApplication(company.id, params.id)
    const form = `/employer/applications/${application.id}/offer`
    // Checked by hand: the default puts the whole form into the session,
    // which is a cookie and too small for it. The page keeps what was typed.
    const [error, data] = await offerDraftValidator.tryValidate(request.all())
    if (error) {
      const messages = error.messages as Array<{ field: string; message: string }>
      session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
      return response.redirect().toPath(form)
    }
    const draft = toDraft(data)
    const problems = termsProblems(draft.terms)
    if (Object.keys(problems).length) {
      session.flashErrors(problems as Record<string, string>)
      return response.redirect().toPath(form)
    }
    try {
      const offer = await saveDraft(application, auth.user!, draft)
      await audit(ctx, 'offer.draft', about(offer, company.id))
      return response.redirect().toPath(`/employer/offers/${offer.id}`)
    } catch (refusal) {
      if (!(refusal instanceof OfferRefused)) throw refusal
      session.flash('error', refusal.message)
      return response.redirect().toPath(`/employer/applications/${application.id}`)
    }
  }

  async show({ inertia, params, company, membership, auth }: HttpContext) {
    const offer = await findForCompany(company.id, params.id)
    return inertia.render(
      'employer/offers/show',
      await offerPageForEmployer(offer, auth.user!, membership.isOwner)
    )
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, session } = ctx
    const offer = await findForCompany(company.id, params.id)
    if (await deleteDraft(offer)) {
      await audit(ctx, 'offer.draft_delete', about(offer, company.id))
      session.flash('success', 'The draft is deleted.')
    } else session.flash('error', 'This is not a draft any more, so it cannot be deleted.')
    return response.redirect().toPath(`/employer/applications/${offer.applicationId}`)
  }

  async send(ctx: HttpContext) {
    return this.#asOwner(
      ctx,
      'offer.send',
      'The offer is sent. The candidate gets an email.',
      (offer) => sendOffer(offer, ctx.auth.user!, ctx.request.input('hash'))
    )
  }

  async withdraw(ctx: HttpContext) {
    return this.#asOwner(
      ctx,
      'offer.withdraw',
      'The offer is withdrawn. The candidate gets an email.',
      withdrawOffer
    )
  }

  async callOff(ctx: HttpContext) {
    return this.#asOwner(
      ctx,
      'offer.call_off',
      'The offer is called off. The candidate gets an email.',
      callOffOffer
    )
  }

  async print({ inertia, params, company, response }: HttpContext) {
    const offer = await findForCompany(company.id, params.id)
    if (!offer.acceptedAt) return response.notFound()
    return inertia.render('offers/print', printedOffer(offer, `/employer/offers/${offer.id}`))
  }

  async record({ params, company, response }: HttpContext) {
    return sendRecord(await findForCompany(company.id, params.id), response)
  }

  /** `work` answers false when a first click did it already: then nothing is noted twice. */
  async #asOwner(
    ctx: HttpContext,
    action: 'offer.send' | 'offer.withdraw' | 'offer.call_off',
    done: string,
    work: (offer: Offer) => Promise<boolean>
  ) {
    const { params, response, company, membership, session } = ctx
    const offer = await findForCompany(company.id, params.id)
    if (!membership.isOwner) {
      return response.forbidden('Only owners can send offers and take them back.')
    }
    try {
      if (await work(offer)) await audit(ctx, action, about(offer, company.id))
      session.flash('success', done)
    } catch (error) {
      if (!(error instanceof OfferRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/employer/offers/${offer.id}`)
  }
}

/** No name and no pay: the log is kept when the account behind the application is gone. */
function about(offer: Offer, companyId: number) {
  return {
    companyId,
    subject: { type: 'offer', id: offer.id },
    meta: { application: offer.applicationId },
  }
}

/** The record to the letter, so that anybody can work out its hash. */
export function sendRecord(offer: Offer, response: HttpContext['response']) {
  if (!offer.record) return response.notFound()
  response.header('content-type', 'application/json; charset=utf-8')
  response.header('content-disposition', `attachment; filename="offer-${offer.id}.json"`)
  response.header('cache-control', 'private, no-store')
  return response.send(offer.record)
}

const suggestedEnd = () => addDays(calendarDate(), OFFER_VALID_DAYS)

function valuesOf(offer: Offer) {
  const { role, kind, pay, hoursPerWeek, startDate, endDate, validUntil } = offer.terms
  return {
    role,
    kind,
    amount: formatAmount(pay.cents),
    currency: pay.currency,
    period: pay.period,
    hoursPerWeek: String(hoursPerWeek),
    startDate,
    endDate: endDate ?? '',
    validUntil,
    body: offer.body,
  }
}

/** The amount stays empty: which part of the range somebody gets is not for us to suggest. */
function suggested({ job, preferences }: Application): ReturnType<typeof valuesOf> {
  const kind: OfferKind = job.employmentType === 'contract' ? 'contractor' : 'employee'
  const start = preferences?.availableFrom
  return {
    role: job.title,
    kind,
    amount: '',
    currency: job.salaryCurrency ?? 'EUR',
    period: job.salaryPeriod ?? 'year',
    hoursPerWeek: preferences?.hoursPerWeek ? String(preferences.hoursPerWeek) : '',
    startDate: start && start > calendarDate() ? start : '',
    endDate: '',
    validUntil: suggestedEnd(),
    body: '',
  }
}
