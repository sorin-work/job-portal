import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import Job from '#models/job'
import JobReport from '#models/job_report'
import { moderationReasonValidator } from '#validators/moderation'
import { notifyOwners } from '#services/moderation_service'

export default class AdminJobsController {
  async hide({ params, request, response, auth, session }: HttpContext) {
    const job = await Job.query()
      .where('id', Number(params.id) || 0)
      .preload('company')
      .firstOrFail()
    const { reason } = await request.validateUsing(moderationReasonValidator)

    job.merge({ hiddenAt: DateTime.now(), hiddenReason: reason, hiddenById: auth.user!.id })
    await job.save()
    await JobReport.query().where('job_id', job.id).where('status', 'open').update({
      status: 'actioned',
      resolved_by_id: auth.user!.id,
      resolved_at: DateTime.now().toSQL(),
    })
    await notifyOwners(job.company, { kind: 'job_hidden', job: job.title, reason })

    session.flash('success', `"${job.title}" is hidden.`)
    return response.redirect().back()
  }

  async unhide({ params, response, session }: HttpContext) {
    const job = await Job.query()
      .where('id', Number(params.id) || 0)
      .preload('company')
      .firstOrFail()
    job.merge({ hiddenAt: null, hiddenReason: null, hiddenById: null })
    await job.save()
    await notifyOwners(job.company, { kind: 'job_restored', job: job.title })
    session.flash('success', `"${job.title}" is visible again.`)
    return response.redirect().back()
  }
}
