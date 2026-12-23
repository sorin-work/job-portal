import type { HttpContext } from '@adonisjs/core/http'
import Application from '#models/application'
import { GENERAL_FIELD_LABELS, type GeneralField } from '#domain/general_interview'
import { generalOverview } from '#presenters/general_interview_presenter'
import {
  GeneralInterviewRefused,
  attach,
  deleteGeneralInterview,
  detach,
  openGeneralInterview,
  stopAttempt,
} from '#services/general_interview_service'
import { practiceOffered } from '#services/practice_interview_service'

/**
 * The candidate's general interviews: which there are, opening and deleting
 * one, and showing it on an application. Taking it is in
 * interviews_controller.ts, like any other.
 */
export default class GeneralInterviewsController {
  async index({ inertia, auth, response }: HttpContext) {
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/general_interviews', {
      interviews: await generalOverview(auth.user!.id),
      practice: await practiceOffered(),
    })
  }

  async open(ctx: HttpContext) {
    const { params, auth, response } = ctx
    try {
      const interview = await openGeneralInterview(auth.user!, params.field)
      return response.redirect().toPath(`/interviews/${interview.id}`)
    } catch (error) {
      return refused(ctx, error, '/profile/interviews')
    }
  }

  async stop({ params, auth, response, session }: HttpContext) {
    if (await stopAttempt(auth.user!, params.field)) {
      session.flash('success', 'You stopped the interview, and what you wrote in it is deleted.')
    }
    return response.redirect().toPath('/profile/interviews')
  }

  async destroy({ params, auth, response, session }: HttpContext) {
    await deleteGeneralInterview(auth.user!, params.field)
    session.flash('success', `Deleted: ${labelOf(params.field)}. No company can read it any more.`)
    return response.redirect().toPath('/profile/interviews')
  }

  async attach(ctx: HttpContext) {
    const { params, auth, response, session } = ctx
    const application = await findOwn(auth.user!.id, params.id)
    const back = `/applications/${application.id}`
    try {
      await attach(auth.user!, application, params.field)
    } catch (error) {
      return refused(ctx, error, back)
    }
    session.flash(
      'success',
      `The team of ${application.job.company.name} can read your interview now.`
    )
    return response.redirect().toPath(back)
  }

  async detach({ params, auth, response, session }: HttpContext) {
    const application = await findOwn(auth.user!.id, params.id)
    await detach(auth.user!, application, params.field)
    session.flash(
      'success',
      `The team of ${application.job.company.name} cannot read it any more. They may have done so before.`
    )
    return response.redirect().toPath(`/applications/${application.id}`)
  }
}

const labelOf = (field: GeneralField) => GENERAL_FIELD_LABELS[field]

async function findOwn(userId: number, id: unknown) {
  return Application.query()
    .where('id', Number(id) || 0)
    .where('candidate_id', userId)
    .preload('job', (q) => q.preload('company'))
    .firstOrFail()
}

function refused({ response, session }: HttpContext, error: unknown, path: string) {
  if (!(error instanceof GeneralInterviewRefused)) throw error
  session.flash('error', error.message)
  return response.redirect().toPath(path)
}
