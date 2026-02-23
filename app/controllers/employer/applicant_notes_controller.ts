import type { HttpContext } from '@adonisjs/core/http'
import ApplicationNote from '#models/application_note'
import ApplicationRating from '#models/application_rating'
import { findApplication } from '#controllers/employer/applicants_controller'
import { noteValidator, ratingValidator } from '#validators/applicant'

/**
 * Notes and ratings are for the company's team only. The candidate never
 * sees them; they are part of what a data access request would have to
 * include (see the roadmap).
 */
export default class ApplicantNotesController {
  async store({ params, request, response, company, auth, session }: HttpContext) {
    const application = await findApplication(company.id, params.id)
    const { body } = await request.validateUsing(noteValidator)
    await ApplicationNote.create({ applicationId: application.id, authorId: auth.user!.id, body })
    session.flash('success', 'Note added.')
    return response.redirect().back()
  }

  async destroy({ params, response, company, auth, session }: HttpContext) {
    const application = await findApplication(company.id, params.id)
    const note = await ApplicationNote.query()
      .where('application_id', application.id)
      .where('id', Number(params.noteId) || 0)
      .firstOrFail()
    if (note.authorId !== auth.user!.id) {
      session.flash('error', 'You can only delete your own notes.')
      return response.redirect().back()
    }
    await note.delete()
    session.flash('success', 'Note deleted.')
    return response.redirect().back()
  }

  async rate({ params, request, response, company, auth }: HttpContext) {
    const application = await findApplication(company.id, params.id)
    const { score } = await request.validateUsing(ratingValidator)
    await ApplicationRating.updateOrCreate(
      { applicationId: application.id, userId: auth.user!.id },
      { score }
    )
    return response.redirect().back()
  }
}
