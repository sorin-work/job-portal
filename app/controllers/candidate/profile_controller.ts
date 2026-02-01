import type { HttpContext } from '@adonisjs/core/http'
import CandidateProfile from '#models/candidate_profile'
import { profileValidator } from '#validators/profile'

export default class ProfileController {
  async show({ inertia, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const profile = await CandidateProfile.forUser(user)
    return inertia.render('candidate/profile', {
      profile: {
        fullName: user.fullName,
        headline: profile.headline ?? '',
        location: profile.location ?? '',
        phone: profile.phone ?? '',
        summary: profile.summary ?? '',
      },
    })
  }

  async update({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(profileValidator)
    user.fullName = data.fullName
    await user.save()

    const profile = await CandidateProfile.forUser(user)
    profile.merge({
      headline: data.headline ?? null,
      location: data.location ?? null,
      phone: data.phone ?? null,
      summary: data.summary ?? null,
    })
    await profile.save()

    session.flash('success', 'Profile saved.')
    return response.redirect().back()
  }
}
