import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import { serializeJobCard } from '#presenters/job_presenter'
import { askedOnSaved } from '#services/asked_skills'
import { parseJobRef } from '#domain/job_ref'

export default class SavedJobsController {
  async index({ inertia, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const jobs = await user
      .related('savedJobs')
      .query()
      .preload('company')
      .preload('tags')
      .orderBy('saved_jobs.created_at', 'desc')

    return inertia.render('candidate/saved', {
      jobs: jobs.map((job) => ({ ...serializeJobCard(job), isOpen: job.isOpen })),
      often: await askedOnSaved(jobs, user.id),
    })
  }

  /**
   * Saving twice is fine; the second time changes nothing.
   */
  async store({ params, auth, response }: HttpContext) {
    const ref = parseJobRef(String(params.ref))
    const job = ref
      ? await Job.query()
          .withScopes((scopes) => scopes.listed())
          .where('jobs.id', ref.id)
          .first()
      : null
    if (!job) return response.notFound()

    await db.rawQuery(
      'INSERT INTO saved_jobs (user_id, job_id, created_at) VALUES (?, ?, now()) ON CONFLICT DO NOTHING',
      [auth.user!.id, job.id]
    )
    return response.redirect().back()
  }

  async destroy({ params, auth, response }: HttpContext) {
    const ref = parseJobRef(String(params.ref))
    if (ref) {
      await db.from('saved_jobs').where('user_id', auth.user!.id).where('job_id', ref.id).delete()
    }
    return response.redirect().back()
  }
}
