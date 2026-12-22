import type { HttpContext } from '@adonisjs/core/http'
import GeneralInterviewGuide from '#models/general_interview_guide'
import { GENERAL_FIELDS, GENERAL_FIELD_LABELS } from '#domain/general_interview'
import { guideProblem } from '#domain/interview'
import { guideForAdmin } from '#presenters/general_interview_presenter'
import { audit } from '#services/audit'
import {
  GeneralInterviewRefused,
  currentGuides,
  saveGeneralGuide,
} from '#services/general_interview_service'
import { llmAvailable } from '#services/llm/index'
import { generalGuideValidator } from '#validators/general_interview'

/** The guides of the general interviews, in versions. */
export default class AdminGeneralInterviewsController {
  async index({ inertia }: HttpContext) {
    const guides = await currentGuides()
    return inertia.render('admin/general_interviews', {
      available: await llmAvailable('interview'),
      fields: GENERAL_FIELDS.map((field) => {
        const guide = guides.get(field)
        return {
          field,
          label: GENERAL_FIELD_LABELS[field],
          version: guide?.version ?? null,
          enabled: guide?.enabled ?? false,
          savedAt: guide?.createdAt.toISO() ?? null,
        }
      }),
    })
  }

  async edit({ inertia, params }: HttpContext) {
    const versions = await GeneralInterviewGuide.query()
      .where('field', params.field)
      .preload('createdBy')
      .orderBy('version', 'desc')
    return inertia.render('admin/general_interview', guideForAdmin(params.field, versions))
  }

  async update(ctx: HttpContext) {
    const { params, request, response, session, auth } = ctx
    const back = `/admin/interviews/${params.field}`
    // Checked by hand: the default puts the whole form into the session,
    // which is a cookie and too small for it. The page keeps what was typed.
    const [error, data] = await generalGuideValidator.tryValidate(request.all())
    const problem = data ? guideProblem(data) : null
    if (error || problem) {
      session.flashErrors(
        error
          ? Object.fromEntries(
              (error.messages as Array<{ field: string; message: string }>).map((m) => [
                m.field,
                m.message,
              ])
            )
          : { maxQuestions: problem! }
      )
      return response.redirect().toPath(back)
    }

    try {
      const guide = await saveGeneralGuide(
        params.field,
        {
          enabled: data.enabled,
          introduction: data.introduction ?? null,
          topics: data.topics.map(({ title, lookFor }) => ({ title, lookFor: lookFor ?? null })),
          minutes: data.minutes,
          maxQuestions: data.maxQuestions,
        },
        data.base,
        auth.user!
      )
      await audit(ctx, 'admin.interview_guide', {
        meta: { field: guide.field, version: guide.version, enabled: guide.enabled },
      })
      session.flash(
        'success',
        guide.enabled
          ? `Version ${guide.version} is what candidates get from now on. Interviews that have started keep theirs.`
          : `Version ${guide.version} is saved and switched off, so nobody can start it.`
      )
    } catch (refusal) {
      if (!(refusal instanceof GeneralInterviewRefused)) throw refusal
      session.flash('error', refusal.message)
    }
    return response.redirect().toPath(back)
  }
}
