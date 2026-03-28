import type { HttpContext } from '@adonisjs/core/http'
import JobAlert from '#models/job_alert'

/**
 * The link at the bottom of every alert email. Opening it shows a button;
 * only the POST deletes the alert, because mail scanners open links.
 */
export default class AlertUnsubscribeController {
  async show({ params, inertia }: HttpContext) {
    const alert = await JobAlert.findBy('unsubscribe_token', String(params.token))
    return inertia.render('alerts/unsubscribe', {
      token: params.token,
      name: alert?.name ?? null,
    })
  }

  async destroy({ params, response, session }: HttpContext) {
    const alert = await JobAlert.findBy('unsubscribe_token', String(params.token))
    if (alert) await alert.delete()
    session.flash('success', 'You will not get emails for that alert any more.')
    return response.redirect('/jobs')
  }
}
