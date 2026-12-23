import type { HttpContext } from '@adonisjs/core/http'
import Engagement from '#models/engagement'
import Timesheet from '#models/timesheet'
import { timeZones } from '#domain/availability'
import { daysOf } from '#domain/engagements'
import { parsePage } from '#domain/paging'
import { addDays, mondayOf } from '#domain/weeks'
import { engagementForContractor, weekRow, weeksPage } from '#presenters/work_presenter'
import { peopleOf } from '#services/company_people'
import { findForContractor, setTimeZone, todayOf } from '#services/engagement_service'
import { engagementTimeZoneValidator } from '#validators/engagement'

/** For whom somebody works, and the weeks that need them. */
export default class WorkController {
  async index({ inertia, auth, response }: HttpContext) {
    const user = auth.getUserOrFail()
    if (user.isEmployer) return response.redirect().toPath('/employer/work')
    const engagements = await Engagement.query()
      .where('contractor_id', user.id)
      .preload('rates')
      .preload('company')
      .preload('application', (q) => q.preload('job'))
      .orderBy('starts_on', 'desc')
      .orderBy('id', 'desc')
    const open = engagements.length
      ? await Timesheet.query()
          .whereIn(
            'engagement_id',
            engagements.map(({ id }) => id)
          )
          .whereNot('status', 'approved')
          .select('engagement_id', 'week_starts_on')
      : []

    const cards = []
    for (const engagement of engagements) {
      const today = todayOf(engagement)
      const thisWeek = mondayOf(today)
      const mondays = [
        thisWeek,
        addDays(thisWeek, -7),
        ...open.filter((s) => s.engagementId === engagement.id).map((s) => s.weekStartsOn),
      ].filter((monday) => daysOf(engagement, monday).some((day) => day <= today))
      const sheets = await Timesheet.query()
        .where('engagement_id', engagement.id)
        .whereIn('week_starts_on', mondays)
        .orderBy('correction', 'asc')
        .preload('days')
      cards.push({
        ...engagementForContractor(engagement),
        // The last two, and older ones that are begun, sent back or waiting.
        weeks: [...new Set(mondays)]
          .sort()
          .reverse()
          .map((monday) => weekRow(engagement, monday, sheets, 'contractor')),
      })
    }
    return inertia.render('candidate/work/index', { engagements: cards })
  }

  async show({ inertia, params, auth, request }: HttpContext) {
    const engagement = await findForContractor(auth.user!.id, params.id)
    const team = await peopleOf(engagement.companyId)
    return inertia.render('candidate/work/engagement', {
      engagement: engagementForContractor(engagement),
      rates: engagement.ratesFrom,
      timeZone: engagement.timeZone,
      timeZones: timeZones(),
      nobodyThere: team.length === 0,
      ...(await weeksPage(engagement, parsePage(request.input('page')), 'contractor')),
    })
  }

  async timeZone({ params, auth, request, response, session }: HttpContext) {
    const engagement = await findForContractor(auth.user!.id, params.id)
    const { timeZone } = await request.validateUsing(engagementTimeZoneValidator)
    await setTimeZone(engagement.id, auth.user!, timeZone)
    session.flash('success', 'Time zone saved.')
    return response.redirect().toPath(`/work/${engagement.id}`)
  }
}
