import type { HttpContext } from '@adonisjs/core/http'
import { errors } from '@adonisjs/lucid'
import { toCsv } from '#domain/csv'
import { MONTHS_SHOWN, parsePeriod, periodStart, reportCsv, verdict } from '#domain/hiring_report'
import { slugify } from '#domain/slug'
import { hiringJobs, hiringNumbers, namesOf } from '#services/hiring_service'

/**
 * How long hiring takes and where applicants wait, for all adverts that
 * somebody reaches or one of them. Numbers about the process: none is about a member of
 * the team, and the only applicants with a name are those who wait the longest.
 */
export default class HiringController {
  async show(ctx: HttpContext) {
    const { jobs, job, period } = await this.#choice(ctx)
    const now = new Date()
    const { report, steps } = await hiringNumbers(job ? [job] : jobs, period, now)
    const names = await namesOf(report.waiting.longest.map((row) => row.id))
    const titles = new Map(jobs.map((row) => [row.id, row.title]))

    return ctx.inertia.render('employer/hiring', {
      period,
      since: periodStart(period, now)?.toISOString() ?? null,
      jobId: job?.id ?? null,
      jobs: jobs.map(({ id, title, client, status, firstPublishedAt }) => ({
        id,
        title,
        client,
        status,
        since: firstPublishedAt?.toISOString() ?? null,
      })),
      verdict: verdict(report),
      report: {
        ...report,
        months: report.months.slice(-MONTHS_SHOWN),
        waiting: {
          ...report.waiting,
          longest: report.waiting.longest.map((row) => ({
            ...row,
            name: names.get(row.id) ?? '',
            job: titles.get(row.jobId) ?? '',
          })),
        },
      },
      monthsLeftOut: Math.max(0, report.months.length - MONTHS_SHOWN),
      steps,
    })
  }

  /** The numbers of the page, with every month. Nothing in it is about a person. */
  async export(ctx: HttpContext) {
    const { jobs, job, period } = await this.#choice(ctx)
    const { report, steps } = await hiringNumbers(job ? [job] : jobs, period)
    const { header, rows } = reportCsv(report, steps)
    const name = [
      'hiring',
      job ? `${job.id}-${slugify(job.title)}` : 'all-adverts',
      period === 'all' ? 'all-time' : `${period}-months`,
    ]
    ctx.response.header('content-type', 'text/csv; charset=utf-8')
    ctx.response.header('content-disposition', `attachment; filename="${name.join('-')}.csv"`)
    ctx.response.header('cache-control', 'private, no-store')
    return toCsv(header, rows)
  }

  /** The advert and the period in the address. An advert they do not reach is a 404. */
  async #choice({ company, membership, request }: HttpContext) {
    const jobs = await hiringJobs({ company, membership })
    const wanted = request.input('job')
    const job = wanted ? jobs.find((row) => row.id === Number(wanted)) : null
    if (job === undefined) throw new errors.E_ROW_NOT_FOUND()
    return { jobs, job, period: parsePeriod(request.input('period')) }
  }
}
