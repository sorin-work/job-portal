import type { HttpContext } from '@adonisjs/core/http'
import ApplicationNote from '#models/application_note'
import { canMove } from '#domain/pipeline'
import { findApplication } from '#services/team_scope'
import { audit } from '#services/audit'
import { LlmError, LlmUnavailable } from '#services/llm/index'
import { draftRejection, rememberDraft, type DraftedBy } from '#services/rejection_drafting'
import { rejectionDraftValidator } from '#validators/rejection'

/**
 * Asks a model for a draft of what to tell an applicant. It answers JSON to
 * the form, which stays open meanwhile. Nothing is saved or sent. The
 * session keeps a mark of the draft, see `readExplanation`.
 */
export default class RejectionsController {
  async draft(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const application = await findApplication(ctx, params.id)
    const { notes: ids, reason } = await request.validateUsing(rejectionDraftValidator)
    if (company.isSuspended) {
      return response.forbidden({ message: 'Your company is suspended.' })
    }
    if (application.anonymisedAt || !canMove(application.status, 'rejected')) {
      return response.conflict({
        message: 'This application cannot be rejected any more. Reload the page.',
      })
    }
    const notes = await ApplicationNote.query()
      .where('application_id', application.id)
      .whereIn('id', ids)
      .orderBy('id')
    if (notes.length < ids.length) {
      return response.conflict({
        message: 'A note you ticked is not there any more. Reload the page and tick again.',
      })
    }

    const log = (answered: boolean, by?: DraftedBy & { draft: boolean }) =>
      audit(ctx, 'application.rejection_ai', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { answered, notes: notes.length, ...by },
      })
    try {
      const { draft, by } = await draftRejection(application, notes, reason ?? null, company)
      if (draft.text) rememberDraft(session, draft.text)
      await log(true, { ...by, draft: draft.text !== null })
      return draft
    } catch (error) {
      if (!(error instanceof LlmError)) throw error
      if (!(error instanceof LlmUnavailable)) await log(false)
      return response.status(error.status).send({ message: error.message })
    }
  }
}
