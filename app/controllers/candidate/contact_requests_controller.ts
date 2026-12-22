import type { HttpContext } from '@adonisjs/core/http'
import CandidateProfile from '#models/candidate_profile'
import ContactRequest from '#models/contact_request'
import { serializeForCandidate } from '#presenters/contact_request_presenter'
import { ContactRefused, acceptRequest, declineRequest } from '#services/contact_request_service'
import { acceptValidator } from '#validators/talent'

/** Companies that would like to talk to the signed-in candidate. */
export default class ContactRequestsController {
  async index({ inertia, auth }: HttpContext) {
    const requests = await ContactRequest.query()
      .where('candidate_id', auth.user!.id)
      .preload('company')
      .preload('job')
      .orderByRaw("(status = 'pending' and expires_at > now()) desc")
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
    return inertia.render('candidate/contact_requests', {
      requests: requests.map(serializeForCandidate),
    })
  }

  async show({ inertia, params, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const request = await ContactRequest.query()
      .where('candidate_id', user.id)
      .where('id', Number(params.id) || 0)
      .preload('company')
      .preload('job')
      .firstOrFail()
    const profile = await CandidateProfile.find(user.id)
    return inertia.render('candidate/contact_request', {
      request: serializeForCandidate(request),
      mine: {
        name: user.fullName,
        email: user.email,
        phone: profile?.phone ?? null,
        cvName: profile?.cvPath ? profile.cvName : null,
      },
    })
  }

  async accept(ctx: HttpContext) {
    const share = await ctx.request.validateUsing(acceptValidator)
    return answer(ctx, 'They can see how to reach you now, and got an email.', (id) =>
      acceptRequest(ctx.auth.getUserOrFail(), id, { phone: !!share.phone, cv: !!share.cv })
    )
  }

  async decline(ctx: HttpContext) {
    return answer(ctx, 'You said no. The company only sees "not interested".', (id) =>
      declineRequest(ctx.auth.getUserOrFail(), id)
    )
  }
}

async function answer(
  { params, response, session }: HttpContext,
  message: string,
  work: (id: number) => Promise<unknown>
) {
  try {
    await work(Number(params.id) || 0)
    session.flash('success', message)
  } catch (error) {
    if (!(error instanceof ContactRefused)) throw error
    session.flash('error', error.message)
  }
  return response.redirect().back()
}
