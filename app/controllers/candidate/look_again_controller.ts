import type { HttpContext } from '@adonisjs/core/http'
import { judgementForCandidate } from '#presenters/look_again_presenter'
import { findJudgement } from '#services/interview_judgement'
import { LookAgainRefused, askToLookAgain } from '#services/look_again_service'
import { lookAgainValidator } from '#validators/look_again'

/**
 * How an interview was judged, for the candidate. While there is nothing they
 * may know, both answer the way they do for an interview that never existed,
 * and before anything else about the request is looked at.
 */
export default class LookAgainController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const judgement = await findJudgement(auth.user!.id, params.id)
    if (!judgement) return response.abort('Not found', 404)
    // Going back in the browser must not show what holds no more.
    response.header('cache-control', 'private, no-store')
    return inertia.render('candidate/judgement', await judgementForCandidate(judgement))
  }

  async store({ params, auth, request, response, session }: HttpContext) {
    const judgement = await findJudgement(auth.user!.id, params.id)
    if (!judgement) return response.abort('Not found', 404)
    const back = () => response.redirect().toPath(`/interviews/${judgement.interview.id}/judgement`)

    // By hand, because the default puts the text into the session cookie.
    const [error, data] = await lookAgainValidator.tryValidate(request.all())
    if (error) {
      const messages = error.messages as Array<{ field: string; message: string }>
      session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
      return back()
    }
    try {
      await askToLookAgain(judgement, data.reason)
      session.flash('success', 'Your request is sent. You get an email when it is answered.')
    } catch (problem) {
      if (!(problem instanceof LookAgainRefused)) throw problem
      session.flash('error', problem.message)
    }
    return back()
  }
}
