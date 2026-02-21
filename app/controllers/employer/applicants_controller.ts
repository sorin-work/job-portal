import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import Application from '#models/application'
import { cvUrl } from '#services/cv_links'
import { movesFrom, STAGES } from '#domain/pipeline'
import { MoveRefused, moveApplication } from '#services/pipeline_service'
import type { ApplicationStatus } from '#models/application'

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
    await application.load('history', (q) => q.preload('changedBy'))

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
        history: application.history.map((change) => ({
          id: change.id,
          from: change.fromStatus,
          to: change.toStatus,
          by:
            change.changedById === application.candidateId
              ? 'Candidate'
              : (change.changedBy?.fullName ?? 'Former member'),
          at: change.createdAt.toISO(),
        })),
      },
      job: { id: application.job.id, title: application.job.title },
    })
  }

  async move({ params, request, response, company, auth, session }: HttpContext) {
    const application = await findApplication(company.id, params.id)
    const to = String(request.input('status')) as ApplicationStatus
    try {
      await moveApplication(application, to, auth.user!, company)
    } catch (error) {
      if (error instanceof MoveRefused) {
        session.flash('error', error.message)
        return response.redirect().back()
      }
      throw error
    }
    session.flash('success', `${application.candidateName} moved to ${to}.`)
    return response.redirect().back()
  }
}

export async function findApplication(companyId: number, id: unknown) {
  return Application.query()
    .where('id', Number(id) || 0)
    .whereHas('job', (q) => q.where('company_id', companyId))
    .preload('job')
    .firstOrFail()
}
