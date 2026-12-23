import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { findApplication } from '#services/team_scope'
import ApplicationNote from '#models/application_note'
import ApplicationRating from '#models/application_rating'
import { noteValidator, ratingValidator } from '#validators/applicant'

/**
 * Notes and ratings are for the company's team only. The candidate never
 * sees them; they are part of what a data access request would have to
 * include (see the roadmap).
 */
export default class ApplicantNotesController {
  async store(ctx: HttpContext) {
    const { params, request, response, company, auth, session } = ctx
    const application = await findApplication(ctx, params.id)
    const { body } = await request.validateUsing(noteValidator)
    await ApplicationNote.create({ applicationId: application.id, authorId: auth.user!.id, body })
    await audit(ctx, 'application.note', {
      companyId: company.id,
      subject: { type: 'application', id: application.id },
    })
    session.flash('success', 'Note added.')
    return response.redirect().back()
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, membership, auth, session } = ctx
    const application = await findApplication(ctx, params.id)
    const note = await ApplicationNote.query()
      .where('application_id', application.id)
      .where('id', Number(params.noteId) || 0)
      // Whoever does not see the notes of others is not told that there is one.
      .if(!membership.may('applicants.whole'), (q) => q.where('author_id', auth.user!.id))
      .firstOrFail()
    if (note.authorId !== auth.user!.id) {
      session.flash('error', 'You can only delete your own notes.')
      return response.redirect().back()
    }
    await note.delete()
    await audit(ctx, 'application.note_delete', {
      companyId: company.id,
      subject: { type: 'application', id: application.id },
    })
    session.flash('success', 'Note deleted.')
    return response.redirect().back()
  }

  async rate(ctx: HttpContext) {
    const { params, request, response, company, auth } = ctx
    const application = await findApplication(ctx, params.id)
    const { score } = await request.validateUsing(ratingValidator)
    await ApplicationRating.updateOrCreate(
      { applicationId: application.id, userId: auth.user!.id },
      { score }
    )
    await audit(ctx, 'application.rate', {
      companyId: company.id,
      subject: { type: 'application', id: application.id },
      meta: { score },
    })
    return response.redirect().back()
  }
}
