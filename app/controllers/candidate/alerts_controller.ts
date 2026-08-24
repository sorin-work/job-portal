import type { HttpContext } from '@adonisjs/core/http'
import JobAlert from '#models/job_alert'
import { alertFrequencyValidator, alertValidator } from '#validators/alert'
import { describeSearch, MAX_ALERTS_PER_USER } from '#domain/alerts'
import { jobSearchQuery, parseJobSearch } from '#domain/job_search'

export default class AlertsController {
  async index({ inertia, auth }: HttpContext) {
    const alerts = await JobAlert.query().where('user_id', auth.user!.id).orderBy('created_at')
    return inertia.render('candidate/alerts', {
      alerts: alerts.map((alert) => ({
        id: alert.id,
        name: alert.name,
        query: alert.query,
        frequency: alert.frequency,
        lastSentAt: alert.lastSentAt?.toISO() ?? null,
      })),
      max: MAX_ALERTS_PER_USER,
    })
  }

  /**
   * The query is parsed and written back, so what gets stored is the
   * normalised search without paging, never what the browser sent.
   */
  async store({ request, response, auth, session }: HttpContext) {
    const data = await request.validateUsing(alertValidator)
    const count = await JobAlert.query().where('user_id', auth.user!.id).count('* as total').first()
    if (Number(count?.$extras.total ?? 0) >= MAX_ALERTS_PER_USER) {
      session.flash('error', `You can have up to ${MAX_ALERTS_PER_USER} alerts. Delete one first.`)
      return response.redirect().back()
    }

    const search = parseJobSearch(Object.fromEntries(new URLSearchParams(data.query)))
    const query = jobSearchQuery({ ...search, page: 1, sort: undefined })
    await JobAlert.create({
      userId: auth.user!.id,
      name: (data.name || describeSearch(search)).slice(0, 120),
      query,
      frequency: data.frequency,
    })

    session.flash('success', `Alert saved. We will email you new matching jobs ${data.frequency}.`)
    return response.redirect().back()
  }

  async update({ params, request, response, auth, session }: HttpContext) {
    const alert = await this.find(auth.user!.id, params.id)
    const { frequency } = await request.validateUsing(alertFrequencyValidator)
    alert.frequency = frequency
    await alert.save()
    session.flash('success', 'Alert updated.')
    return response.redirect().back()
  }

  async destroy({ params, response, auth, session }: HttpContext) {
    const alert = await this.find(auth.user!.id, params.id)
    await alert.delete()
    session.flash('success', 'Alert deleted.')
    return response.redirect().back()
  }

  private find(userId: number, id: unknown) {
    return JobAlert.query()
      .where('user_id', userId)
      .where('id', Number(id) || 0)
      .firstOrFail()
  }
}
