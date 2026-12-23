import type { HttpContext } from '@adonisjs/core/http'
import Engagement from '#models/engagement'
import { calendarDate } from '#domain/availability'
import { formatMinutes, parseRate } from '#domain/hourly_pay'
import { formatAmount } from '#domain/offer'
import { parsePage } from '#domain/paging'
import { addDays } from '#domain/weeks'
import { engagementForCompany, serializeSheet, weeksPage } from '#presenters/work_presenter'
import { openBeforeStart } from '#presenters/project_start_presenter'
import { audit } from '#services/audit'
import {
  WorkRefused,
  approvedUntil,
  findForCompany,
  removeEngagement,
  setRate,
  startEngagement,
  todayOf,
  updateEngagement,
} from '#services/engagement_service'
import { acceptedOfferOf } from '#services/offer_service'
import { sheetsOf, waitingSheets } from '#services/timesheet_service'
import { findApplication, onlyApplicants } from '#services/team_scope'
import {
  parseWeeklyLimit,
  rateValidator,
  startEngagementValidator,
  updateEngagementValidator,
} from '#validators/engagement'

/** Who works for the company, on what terms, and which weeks wait for it. */
export default class EngagementsController {
  async index({ inertia, request, company, membership, auth }: HttpContext) {
    const team = { company, membership }
    const ended = request.input('show') === 'ended'
    const me = auth.user!.id
    const query = Engagement.query()
      .where('company_id', company.id)
      .whereHas('application', (q) => onlyApplicants(q, team))
      .preload('rates')
      .preload('application')
    // By the calendar in UTC; the page says for each one what it is today.
    const today = calendarDate()
    if (ended) query.where('ends_on', '<', today).orderBy('ends_on', 'desc')
    else {
      query
        .where((q) => q.whereNull('ends_on').orWhere('ends_on', '>=', today))
        .orderBy('starts_on', 'desc')
    }
    const result = await query.orderBy('id', 'desc').paginate(parsePage(request.input('page')), 30)

    const submitted = await waitingSheets(team)
    const waiting = await Promise.all(
      submitted.map(async (sheet) => {
        const sheets = sheet.isCorrection
          ? await sheetsOf(sheet.engagementId, sheet.weekStartsOn)
          : [sheet]
        const { id, monday, correction, minutes, amount, overLimit, submittedAt } = serializeSheet(
          sheet.engagement,
          sheet,
          sheets,
          'company'
        )
        return {
          id,
          monday,
          isCorrection: correction > 0,
          minutes: minutes!,
          amount: amount!,
          overLimit,
          submittedAt: submittedAt!,
          currency: sheet.engagement.currency,
          title: sheet.engagement.title,
          name: sheet.engagement.application.candidateName,
          isOwn: sheet.engagement.contractorId === me,
        }
      })
    )
    return inertia.render('employer/work/index', {
      waiting,
      ended,
      engagements: result.all().map((engagement) => engagementForCompany(engagement, me)),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage },
      worksHereToo:
        (await Engagement.query().where({ company_id: company.id, contractor_id: me }).first()) !==
        null,
    })
  }

  /** The form, filled in from the accepted offer or from the engagement before. */
  async create({ inertia, request, response, company, membership, session }: HttpContext) {
    const application = await findApplication({ company, membership }, request.input('application'))
    if (application.status !== 'hired' || application.candidateId === null) {
      session.flash('error', 'Only somebody who was hired can start to work.')
      return response.redirect().toPath(`/employer/applications/${application.id}`)
    }
    const offer = await acceptedOfferOf(application.id)
    const before = await Engagement.query()
      .where('application_id', application.id)
      .preload('rates')
      .orderBy('starts_on', 'desc')
      .first()
    const today = calendarDate()
    const byHour = offer?.payPeriod === 'hour'
    const initial = before
      ? {
          title: before.title,
          currency: before.currency,
          rate: formatAmount(before.rates.at(-1)!.rate),
          weeklyHours: hours(before.weeklyLimitMinutes),
          startsOn:
            before.endsOn !== null && before.endsOn >= today ? addDays(before.endsOn, 1) : today,
          endsOn: '',
        }
      : offer
        ? {
            title: offer.role,
            currency: offer.payCurrency,
            rate: byHour ? formatAmount(offer.payCents) : '',
            weeklyHours: hours(Math.round(offer.hoursPerWeek * 60)),
            startsOn: offer.terms.startDate,
            endsOn: offer.terms.endDate ?? '',
          }
        : {
            title: application.job.title,
            currency: application.job.salaryCurrency ?? 'EUR',
            rate: '',
            weeklyHours: '40',
            startsOn: today,
            endsOn: '',
          }
    return inertia.render('employer/work/new', {
      application: { id: application.id, name: application.candidateName },
      initial,
      from: before ? ('engagement' as const) : offer ? ('offer' as const) : null,
      offer: offer && { kind: offer.kind, byHour },
      openBefore: membership.may('projects.manage') ? await openBeforeStart(application.id) : [],
    })
  }

  async store(ctx: HttpContext) {
    const { request, response, company, auth, session } = ctx
    const data = await request.validateUsing(startEngagementValidator)
    const application = await findApplication(ctx, data.applicationId)
    const terms = {
      title: data.title,
      currency: data.currency,
      rate: parseRate(data.rate)!,
      weeklyLimitMinutes: parseWeeklyLimit(data.weeklyHours)!,
      startsOn: data.startsOn,
      endsOn: data.endsOn ?? null,
    }
    const started = await orRefuse(ctx, () => startEngagement(application, auth.user!, terms))
    if (!started) return response.redirect().back()
    await audit(ctx, 'work.engagement_start', {
      companyId: company.id,
      subject: { type: 'engagement', id: started.id },
      meta: { ...terms, application: application.id },
    })
    session.flash(
      'success',
      `${application.candidateName} can enter hours now and gets an email about it.`
    )
    return response.redirect().toPath(`/employer/work/${started.id}`)
  }

  async show({ inertia, params, company, membership, auth, request }: HttpContext) {
    const engagement = await findForCompany({ company, membership }, params.id)
    const until = await approvedUntil(engagement)
    return inertia.render('employer/work/engagement', {
      engagement: engagementForCompany(engagement, auth.user!.id),
      job: { id: engagement.application.job.id, title: engagement.application.job.title },
      rates: engagement.ratesFrom,
      today: todayOf(engagement),
      /** The first day another rate can start on, or null when nothing is approved yet. */
      rateFrom: until && addDays(until, 1),
      ...(await weeksPage(engagement, parsePage(request.input('page')), 'company')),
    })
  }

  async update(ctx: HttpContext) {
    const { request, params, company, auth, session } = ctx
    const engagement = await findForCompany(ctx, params.id)
    const data = await request.validateUsing(updateEngagementValidator)
    const terms = {
      title: data.title,
      weeklyLimitMinutes: parseWeeklyLimit(data.weeklyHours)!,
      endsOn: data.endsOn ?? null,
    }
    // False when it was so already.
    const changed = await orRefuse(ctx, () => updateEngagement(engagement.id, auth.user!, terms))
    if (changed) {
      await audit(ctx, 'work.engagement_update', {
        companyId: company.id,
        subject: { type: 'engagement', id: engagement.id },
        meta: terms,
      })
      session.flash('success', 'Saved. The contractor gets an email about it.')
    }
    return toEngagement(ctx, engagement)
  }

  async rate(ctx: HttpContext) {
    const { request, params, company, auth, session } = ctx
    const engagement = await findForCompany(ctx, params.id)
    const data = await request.validateUsing(rateValidator)
    const change = { rate: parseRate(data.rate)!, startsOn: data.startsOn }
    const done = await orRefuse(ctx, async () => {
      await setRate(engagement.id, auth.user!, change)
      return true
    })
    if (done) {
      await audit(ctx, 'work.engagement_rate', {
        companyId: company.id,
        subject: { type: 'engagement', id: engagement.id },
        meta: { ...change, currency: engagement.currency },
      })
      session.flash('success', 'New rate saved. The contractor gets an email about it.')
    }
    return toEngagement(ctx, engagement)
  }

  async destroy(ctx: HttpContext) {
    const { params, company, auth, session, response } = ctx
    const engagement = await findForCompany(ctx, params.id)
    const removed = await orRefuse(ctx, async () => {
      await removeEngagement(engagement.id, auth.user!)
      return true
    })
    if (!removed) return toEngagement(ctx, engagement)
    await audit(ctx, 'work.engagement_remove', {
      companyId: company.id,
      subject: { type: 'engagement', id: engagement.id },
      meta: { application: engagement.applicationId },
    })
    session.flash('success', 'Engagement removed. The contractor gets an email about it.')
    return response.redirect().toPath('/employer/work')
  }
}

const hours = (minutes: number) => (minutes % 60 ? formatMinutes(minutes) : String(minutes / 60))

function toEngagement({ response }: HttpContext, { id }: Engagement) {
  return response.redirect().toPath(`/employer/work/${id}`)
}

/** Runs it, and puts a refusal next to its field or at the top of the page. */
export async function orRefuse<Result>(
  { session }: HttpContext,
  work: () => Promise<Result>
): Promise<Result | null> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof WorkRefused)) throw error
    if (error.field) session.flashErrors({ [error.field]: error.message })
    else session.flash('error', error.message)
    return null
  }
}
