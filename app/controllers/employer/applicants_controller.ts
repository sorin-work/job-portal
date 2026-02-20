import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import Application from '#models/application'
import { cvUrl } from '#services/cv_links'
import { movesFrom, STAGES } from '#domain/pipeline'

/**
 * The applicants of one advert and one application in detail. Every query
 * joins through the advert to the signed-in member's company.
 */
export default class ApplicantsController {
  async index({ inertia, params, request, company }: HttpContext) {
    const job = await Job.query()
      .where('company_id', company.id)
      .where('id', Number(params.id) || 0)
      .firstOrFail()

    const stage = request.input('stage')
    const query = Application.query().where('job_id', job.id).orderBy('created_at', 'desc')
    if ([...STAGES, 'withdrawn'].includes(stage)) query.where('status', stage)
    const applications = await query

    const counts = await db
      .from('applications')
      .where('job_id', job.id)
      .groupBy('status')
      .select('status')
      .count('* as total')

    return inertia.render('employer/applicants/index', {
      job: { id: job.id, title: job.title, status: job.status, path: job.path },
      stage: stage ?? null,
      counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.total)])),
      applications: applications.map((application) => ({
        id: application.id,
        name: application.candidateName,
        headline: application.candidateHeadline,
        status: application.status,
        createdAt: application.createdAt.toISO(),
      })),
    })
  }

  async show({ inertia, params, company }: HttpContext) {
    const application = await findApplication(company.id, params.id)
    await application.load('answers', (q) => q.preload('question'))

    return inertia.render('employer/applicants/show', {
      application: {
        id: application.id,
        status: application.status,
        name: application.candidateName,
        email: application.candidateEmail,
        phone: application.candidatePhone,
        headline: application.candidateHeadline,
        coverLetter: application.coverLetter,
        createdAt: application.createdAt.toISO(),
        withdrawnAt: application.withdrawnAt?.toISO() ?? null,
        anonymised: application.anonymisedAt !== null,
        cv: application.cvPath
          ? { name: application.cvName ?? 'cv.pdf', url: cvUrl('application', application.id) }
          : null,
        answers: application.answers
          .sort((a, b) => a.question.position - b.question.position)
          .map((answer) => ({ prompt: answer.question.prompt, answer: answer.answer })),
        moves: movesFrom(application.status),
      },
      job: { id: application.job.id, title: application.job.title },
    })
  }
}

export async function findApplication(companyId: number, id: unknown) {
  return Application.query()
    .where('id', Number(id) || 0)
    .whereHas('job', (q) => q.where('company_id', companyId))
    .preload('job')
    .firstOrFail()
}
