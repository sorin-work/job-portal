import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { queueOverview, retryFailed } from '#services/background/queue'
import { schedulerOverview } from '#services/scheduler/rounds'

/** Emails and other background work: what waits, and what was given up. */
export default class AdminBackgroundJobsController {
  async index({ inertia }: HttpContext) {
    return inertia.render('admin/background', {
      ...(await queueOverview()),
      scheduler: await schedulerOverview(),
    })
  }

  /** One job, or all of them without an id. */
  async retry(ctx: HttpContext) {
    const { params, response, session } = ctx
    const id = params.id === undefined ? undefined : Number(params.id)
    const count = await retryFailed(id)
    if (count === 0) {
      session.flash('error', 'There is nothing to try again.')
    } else {
      await audit(ctx, 'admin.background_retry', { meta: { count, job: id ?? null } })
      session.flash('success', count === 1 ? 'It is tried again.' : `${count} are tried again.`)
    }
    return response.redirect().toPath('/admin/background')
  }
}
