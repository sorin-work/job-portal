import type { HttpContext } from '@adonisjs/core/http'
import CandidateProfile from '#models/candidate_profile'
import ContactRequest from '#models/contact_request'
import { sharedPreferences } from '#domain/availability'
import {
  serializeForCandidate,
  serializeInvitationForm,
} from '#presenters/contact_request_presenter'
import {
  AnswersRefused,
  ContactRefused,
  acceptRequest,
  declineRequest,
} from '#services/contact_request_service'
import { acceptValidator } from '#validators/talent'
import { toAnswers } from '#validators/work_preferences'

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
      invitation: await serializeInvitationForm(request, user),
      mine: {
        name: user.fullName,
        email: user.email,
        phone: profile?.phone ?? null,
        cvName: profile?.cvPath ? profile.cvName : null,
      },
    })
  }

  async accept(ctx: HttpContext) {
    const { request, response, session, auth } = ctx
    const data = await request.validateUsing(acceptValidator)
    return answer(ctx, async (id) => {
      const accepted = await acceptRequest(auth.getUserOrFail(), id, {
        phone: !!data.phone,
        cv: !!data.cv,
        coverLetter: data.coverLetter ?? null,
        preferences: data.preferences ? sharedPreferences(toAnswers(data.preferences)) : null,
        answers: request.input('answers'),
      })
      const company = accepted.request.job.company.name
      const { applicationId } = accepted.request
      if (!applicationId) {
        session.flash('success', 'They can see how to reach you now, and got an email.')
        return response.redirect().back()
      }
      session.flash(
        'success',
        accepted.isNew
          ? `Your application to ${company} is sent.`
          : `${company} knows now that the profile is yours.`
      )
      return response
        .redirect()
        .toPath(
          accepted.interview
            ? `/interviews/${accepted.interview.id}`
            : `/applications/${applicationId}`
        )
    })
  }

  async decline(ctx: HttpContext) {
    return answer(ctx, async (id) => {
      await declineRequest(ctx.auth.getUserOrFail(), id)
      ctx.session.flash('success', 'You said no. The company only sees "not interested".')
      return ctx.response.redirect().back()
    })
  }
}

/** Runs the work; what cannot be done goes back to the page as a message. */
async function answer(
  { params, response, session }: HttpContext,
  work: (id: number) => Promise<void>
) {
  try {
    return await work(Number(params.id) || 0)
  } catch (error) {
    if (error instanceof AnswersRefused) session.flashErrors(error.errors)
    else if (error instanceof ContactRefused) session.flash('error', error.message)
    else throw error
    return response.redirect().back()
  }
}
