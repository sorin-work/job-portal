import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import CandidateProfile from '#models/candidate_profile'
import CandidatePreference from '#models/candidate_preference'
import { serializeOwnPreferences } from '#presenters/availability_presenter'
import { DateTime } from 'luxon'
import { cvValidator, profileValidator } from '#validators/profile'
import { CvRejected, deleteCv, storeCv } from '#services/cv_storage'
import { cvUrl } from '#services/cv_links'
import { cleanPdfName } from '#domain/pdf'
import { loadStructuredProfile, skillSuggestions } from '#services/profile_service'
import { identityOf } from '#services/identity/verification_service'
import { currentCvImport, discardCvImport } from '#services/cv_import_service'
import { llmAvailable } from '#services/llm/index'
import { standingChoice } from '#services/adjustments'
import { generalSummary } from '#presenters/general_interview_presenter'
import { refreshTalentProfile, talentSettings } from '#services/talent_service'
import { practiceOffered } from '#services/practice_interview_service'
import { profileSources } from '#services/profile_sources'
import { advertToReturnTo } from '#services/asked_skills'
import { testsFor } from '#presenters/skill_test_presenter'

export default class ProfileController {
  async show({ inertia, auth, request }: HttpContext) {
    const user = auth.getUserOrFail()
    const profile = await CandidateProfile.forUser(user)
    const cvImport = await currentCvImport(user.id)
    const { visibleSince } = await talentSettings(user)
    return inertia.render('candidate/profile', {
      profile: {
        fullName: user.fullName,
        headline: profile.headline ?? '',
        location: profile.location ?? '',
        phone: profile.phone ?? '',
        summary: profile.summary ?? '',
      },
      cv: profile.cvPath
        ? {
            name: profile.cvName,
            size: profile.cvSize,
            uploadedAt: profile.cvUploadedAt?.toISO() ?? null,
            url: cvUrl('profile', user.id),
          }
        : null,
      cvImport: {
        available: await llmAvailable('cv_import'),
        status: cvImport?.status ?? null,
      },
      structured: await loadStructuredProfile(user.id),
      skillSuggestions: await skillSuggestions(),
      preferences: serializeOwnPreferences(await CandidatePreference.find(user.id)),
      identity: await identityOf(user.id),
      inTalentPool: visibleSince !== null,
      generalInterviews: await generalSummary(user.id),
      timeChoice: await standingChoice(user.id),
      skillTests: await testsFor(user.id),
      sources: await profileSources(user.id),
      practice: await practiceOffered(),
      advert: await advertToReturnTo(request.url(true), request.qs().advert),
    })
  }

  async update({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const data = await request.validateUsing(profileValidator)
    user.fullName = data.fullName
    // Together with the identity check, which a new name makes outdated.
    await db.transaction(async (trx) => {
      await user.useTransaction(trx).save()
    })

    const profile = await CandidateProfile.forUser(user)
    profile.merge({
      headline: data.headline ?? null,
      location: data.location ?? null,
      phone: data.phone ?? null,
      summary: data.summary ?? null,
    })
    await profile.save()
    await refreshTalentProfile(user.id)

    session.flash('success', 'Profile saved.')
    return response.redirect().back()
  }

  async uploadCv({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const { cv } = await request.validateUsing(cvValidator)

    let stored
    try {
      stored = await storeCv(cv)
    } catch (error) {
      if (error instanceof CvRejected) {
        session.flashErrors({ cv: error.message })
        return response.redirect().back()
      }
      throw error
    }

    const profile = await CandidateProfile.forUser(user)
    const previous = profile.cvPath
    profile.merge({
      cvPath: stored.key,
      cvName: cleanPdfName(cv.clientName),
      cvSize: stored.size,
      cvUploadedAt: DateTime.now(),
    })
    await profile.save()
    await deleteCv(previous)
    // Suggestions from the old file would only confuse.
    await discardCvImport(user.id)

    session.flash('success', 'CV uploaded.')
    return response.redirect().back()
  }

  async deleteCv({ response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const profile = await CandidateProfile.find(user.id)
    if (profile?.cvPath) {
      const key = profile.cvPath
      profile.merge({ cvPath: null, cvName: null, cvSize: null, cvUploadedAt: null })
      await profile.save()
      await deleteCv(key)
      await discardCvImport(user.id)
    }
    session.flash('success', 'CV removed from your profile. Applications you sent keep their copy.')
    return response.redirect().back()
  }
}
