import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import JobReport from '#models/job_report'
import db from '@adonisjs/lucid/services/db'
import { reportValidator } from '#validators/report'
import { parseJobRef } from '#domain/job_ref'

export default class ReportsController {
  /**
   * Anyone signed in can report an advert. A second report from the same
   * person while the first is open only updates it, so one person cannot
   * push an advert up the queue.
   */
  async store({ params, request, response, auth, session }: HttpContext) {
    const ref = parseJobRef(String(params.ref))
    const job = ref ? await Job.find(ref.id) : null
    if (!job || job.status === 'draft') return response.notFound()

    const ownCompany = await db
      .from('company_members')
      .where({ user_id: auth.user!.id, company_id: job.companyId })
      .first()
    if (ownCompany) {
      session.flash('error', 'This is an advert of your own company. Edit or close it instead.')
      return response.redirect().back()
    }

    const data = await request.validateUsing(reportValidator)
    const open = await JobReport.query()
      .where('job_id', job.id)
      .where('reporter_id', auth.user!.id)
      .where('status', 'open')
      .first()

    if (open) {
      open.merge({ reason: data.reason, details: data.details ?? null })
      await open.save()
    } else {
      await JobReport.create({
        jobId: job.id,
        reporterId: auth.user!.id,
        reason: data.reason,
        details: data.details ?? null,
        status: 'open',
      })
    }

    session.flash('success', 'Thanks. Someone will look at this advert.')
    return response.redirect().back()
  }
}
