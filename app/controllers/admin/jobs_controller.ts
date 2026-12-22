import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { DateTime } from 'luxon'
import Job from '#models/job'
import JobReport from '#models/job_report'
import { moderationReasonValidator } from '#validators/moderation'
import { notifyOwners, ownAdvert } from '#services/moderation_service'

export default class AdminJobsController {
  async hide(ctx: HttpContext) {
    const { params, request, response, auth, session } = ctx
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

    await audit(ctx, 'admin.job_hide', {
      companyId: job.companyId,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, reason, ...ownAdvert(job) },
    })
    session.flash('success', `"${job.title}" is hidden.`)
    return response.redirect().back()
  }

  async unhide(ctx: HttpContext) {
    const { params, response, session } = ctx
    const job = await Job.query()
      .where('id', Number(params.id) || 0)
      .preload('company')
      .firstOrFail()
    job.merge({ hiddenAt: null, hiddenReason: null, hiddenById: null })
    await job.save()
    await notifyOwners(job.company, { kind: 'job_restored', job: job.title })
    await audit(ctx, 'admin.job_unhide', {
      companyId: job.companyId,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, ...ownAdvert(job) },
    })
    session.flash('success', `"${job.title}" is visible again.`)
    return response.redirect().back()
  }
}
