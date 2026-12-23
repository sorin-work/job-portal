import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { onlyAdverts, type Team } from '#services/team_scope'

/**
 * The numbers on the employer dashboard. Plain counts from a handful of
 * grouped queries; nothing is cached, which is fine for companies with a few
 * hundred applications and would need a look for much larger ones. They are
 * about the adverts this person reaches; an interviewer reaches none.
 */
export async function companyCounts(team: Team) {
  const adverts = () => onlyAdverts(db.from('jobs').where('jobs.company_id', team.company.id), team)

  const jobs = await adverts().groupBy('status').select('status').count('* as total')

  const stages = await adverts()
    .join('applications', 'applications.job_id', 'jobs.id')
    .groupBy('applications.status')
    .select('applications.status')
    .count('* as total')

  const weekAgo = DateTime.now().minus({ days: 7 }).toJSDate()
  const lastWeek = await adverts()
    .join('applications', 'applications.job_id', 'jobs.id')
    .where('applications.created_at', '>=', weekAgo)
    .count('* as total')
    .first()

  const soon = DateTime.now().plus({ days: 7 }).toJSDate()
  const expiringSoon = await adverts()
    .where('status', 'published')
    .whereNull('hidden_at')
    .where('expires_at', '<=', soon)
    .count('* as total')
    .first()

  const topJobs = await adverts()
    .leftJoin('applications', 'applications.job_id', 'jobs.id')
    .where('jobs.status', 'published')
    .groupBy('jobs.id', 'jobs.title')
    .select('jobs.id', 'jobs.title')
    .count('applications.id as applicants')
    .select(
      db.raw("count(applications.id) filter (where applications.status = 'new') as new_applicants")
    )
    .orderBy('applicants', 'desc')
    .limit(5)

  const hidden = await adverts().whereNotNull('hidden_at').count('* as total').first()

  const toMap = (rows: Array<{ status: string; total: string | number }>) =>
    Object.fromEntries(rows.map((row) => [row.status, Number(row.total)]))

  return {
    jobs: toMap(jobs),
    stages: toMap(stages),
    applicationsLastWeek: Number(lastWeek?.total ?? 0),
    expiringSoon: Number(expiringSoon?.total ?? 0),
    hidden: Number(hidden?.total ?? 0),
    topJobs: topJobs.map((row) => ({
      id: row.id as number,
      title: row.title as string,
      applicants: Number(row.applicants),
      newApplicants: Number(row.new_applicants),
    })),
  }
}
