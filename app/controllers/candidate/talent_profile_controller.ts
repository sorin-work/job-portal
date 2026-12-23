import type { HttpContext } from '@adonisjs/core/http'
import { publicCandidate } from '#domain/talent'
import { meaningChoice } from '#services/meaning/tracking'
import {
  TalentRefused,
  saveTalentSettings,
  setCompanyHidden,
  switchOff,
  switchOn,
  talentOverview,
} from '#services/talent_service'
import {
  companyChoiceValidator,
  switchOnValidator,
  talentSettingsValidator,
} from '#validators/talent'

/**
 * "Companies can find me": the switch, the preview and the companies the
 * candidate hides from.
 */
export default class TalentProfileController {
  async show({ inertia, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const { settings, source, companies, problem } = await talentOverview(user)
    return inertia.render('candidate/visibility', {
      visibleSince: settings.visibleSince?.toISO() ?? null,
      problem,
      settings: {
        country: settings.country ?? '',
        showEmployers: settings.showEmployers,
        showInterviews: settings.showInterviews,
      },
      // The same function that makes the page of the company.
      preview: publicCandidate(source, new Date()),
      companies,
      meaning: await meaningChoice(user.id),
    })
  }

  async update({ request, response, auth, session }: HttpContext) {
    const data = await request.validateUsing(talentSettingsValidator)
    await saveTalentSettings(auth.getUserOrFail(), {
      country: data.country ?? null,
      showEmployers: data.showEmployers,
      showInterviews: data.showInterviews,
    })
    session.flash('success', 'Saved. The preview shows how it looks now.')
    return response.redirect().back()
  }

  async switchOn(ctx: HttpContext) {
    await ctx.request.validateUsing(switchOnValidator)
    return attempt(
      ctx,
      'error',
      'Companies can find you now. You can switch it off any time.',
      () => switchOn(ctx.auth.getUserOrFail())
    )
  }

  async switchOff({ response, auth, session }: HttpContext) {
    await switchOff(auth.getUserOrFail())
    session.flash('success', 'Companies cannot find you any more. Open requests have ended.')
    return response.redirect().back()
  }

  async setCompany(ctx: HttpContext) {
    const { name, hidden } = await ctx.request.validateUsing(companyChoiceValidator)
    return attempt(
      ctx,
      'name',
      hidden ? `You are hidden from ${name}.` : `You no longer hide from ${name}.`,
      () => setCompanyHidden(ctx.auth.getUserOrFail(), name, hidden)
    )
  }
}

/** Goes back with the message, or with the reason at a field or on top. */
async function attempt(
  { response, session }: HttpContext,
  problemAt: 'name' | 'error',
  message: string,
  work: () => Promise<unknown>
) {
  try {
    await work()
    session.flash('success', message)
  } catch (error) {
    if (!(error instanceof TalentRefused)) throw error
    if (problemAt === 'error') session.flash('error', error.message)
    else session.flashErrors({ [problemAt]: error.message })
  }
  return response.redirect().back()
}
