import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import JobReport from '#models/job_report'
import { REPORT_REASONS } from '#domain/reports'

export default class AdminReportsController {
  /**
   * Open reports grouped by advert, the advert with most reports first.
   */
  async index({ inertia, request }: HttpContext) {
    const status = ['open', 'dismissed', 'actioned'].includes(request.input('status'))
      ? request.input('status')
      : 'open'

    const reports = await JobReport.query()
      .where('status', status)
      .preload('job', (q) => q.preload('company'))
      .preload('reporter')
      .orderBy('created_at', 'desc')
      .limit(200)

    const byJob = new Map<number, typeof reports>()
    for (const report of reports) {
      byJob.set(report.jobId, [...(byJob.get(report.jobId) ?? []), report])
    }

    const groups = [...byJob.values()]
      .sort((a, b) => b.length - a.length)
      .map((items) => {
        const job = items[0].job
        return {
          job: {
            id: job.id,
            title: job.title,
            path: job.path,
            status: job.status,
            hidden: job.hiddenAt !== null,
            company: {
              id: job.company.id,
              name: job.company.name,
              suspended: job.company.isSuspended,
            },
          },
          reports: items.map((report) => ({
            id: report.id,
            reason: REPORT_REASONS[report.reason] ?? report.reason,
            details: report.details,
            reporter: report.reporter?.email ?? 'Deleted account',
            at: report.createdAt.toISO(),
          })),
        }
      })

    const counts = await db
      .from('job_reports')
      .groupBy('status')
      .select('status')
      .count('* as total')
    return inertia.render('admin/reports', {
      status,
      groups,
      counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.total)])),
    })
  }

  /**
   * Closes the open reports of one advert without doing anything to it.
   */
  async dismiss(ctx: HttpContext) {
    const { params, response, auth, session } = ctx
    const count = await JobReport.query()
      .where('job_id', Number(params.jobId) || 0)
      .where('status', 'open')
      .update({
        status: 'dismissed',
        resolved_by_id: auth.user!.id,
        resolved_at: DateTime.now().toSQL(),
      })
    const dismissed = Number(Array.isArray(count) ? count[0] : count)
    await audit(ctx, 'admin.reports_dismiss', {
      subject: { type: 'job', id: Number(params.jobId) },
      meta: { count: dismissed },
    })
    session.flash('success', `${dismissed} reports dismissed.`)
    return response.redirect().back()
  }
}
