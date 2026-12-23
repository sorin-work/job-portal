import type { HttpContext } from '@adonisjs/core/http'
import { errors as vineErrors } from '@vinejs/vine'
import CandidateProfile from '#models/candidate_profile'
import type { ImportSource } from '#domain/profile'
import { llmAvailable, LlmUnavailable } from '#services/llm/index'
import {
  ChoiceRefused,
  NoCv,
  currentCvImport,
  discardCvImport,
  isInLine,
  reviewImport,
  saveCvImport,
  startCvImport,
} from '#services/cv_import_service'
import { cvImportSaveValidator } from '#validators/cv_import'

const PAGE = '/profile/cv-import'

/**
 * The pages that show suggestions. Saving and throwing away is a PUT and a
 * DELETE on each of them, and comes back to it with what is wrong.
 */
const SOURCES: Record<string, ImportSource> = {
  [PAGE]: 'cv',
  '/profile/github': 'github',
  '/profile/linkedin': 'linkedin',
}

/**
 * Filling in the profile from the CV. One page for all of it: what happens to
 * the text, the wait, and the suggestions to choose from.
 */
export default class CvImportController {
  async show({ inertia, auth, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const current = await currentCvImport(user.id)
    const available = await llmAvailable('cv_import')
    // Suggestions that are there already need no model.
    if (!available && current?.status !== 'ready') {
      session.flash('error', new LlmUnavailable().message)
      return response.redirect().toPath('/profile')
    }

    const profile = await CandidateProfile.forUser(user)
    return inertia.render('candidate/cv_import', {
      cvName: profile.cvPath ? profile.cvName : null,
      current: current && {
        id: current.id,
        status: current.status,
        inLine: await isInLine(current),
        error: current.error,
        retryable: current.retryable,
        cut: current.cut,
      },
      review: await reviewImport(current),
    })
  }

  async start({ auth, response, session }: HttpContext) {
    try {
      await startCvImport(auth.getUserOrFail().id)
    } catch (error) {
      if (!(error instanceof LlmUnavailable || error instanceof NoCv)) throw error
      session.flash('error', error.message)
      return response.redirect().toPath('/profile')
    }
    return response.redirect().toPath(PAGE)
  }

  async save({ request, route, auth, response, session }: HttpContext) {
    try {
      const choice = await cvImportSaveValidator.validate(request.all())
      const saved = await saveCvImport(auth.getUserOrFail().id, choice)
      if (saved) session.flash('success', 'Your profile is filled in. Have a last look at it.')
      else session.flash('error', 'These suggestions were saved or removed already.')
      return response.redirect().toPath('/profile')
    } catch (error) {
      // By hand, because the default puts the whole form into the session,
      // which is a cookie. For the same reason a few errors have to do.
      let errors: Record<string, string>
      if (error instanceof ChoiceRefused) errors = error.errors
      else if (error instanceof vineErrors.E_VALIDATION_ERROR) {
        const messages = error.messages as Array<{ field: string; message: string }>
        errors = Object.fromEntries(messages.map(({ field, message }) => [field, message]))
      } else throw error
      session.flashErrors(Object.fromEntries(Object.entries(errors).slice(0, 12)))
      return response.redirect().toPath(route!.pattern)
    }
  }

  async discard({ route, auth, response, session }: HttpContext) {
    await discardCvImport(auth.getUserOrFail().id, SOURCES[route!.pattern])
    session.flash('success', 'The suggestions are gone. Your profile is as it was.')
    return response.redirect().toPath('/profile')
  }
}
