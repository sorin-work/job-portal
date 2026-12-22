import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import CandidatePreference from '#models/candidate_preference'
import { toAnswers, workPreferencesValidator } from '#validators/work_preferences'

export default class WorkPreferencesController {
  /**
   * Saves the whole form: a field that is not sent is cleared. Applications
   * sent earlier keep their own copy.
   */
  async update({ request, response, auth, session }: HttpContext) {
    const data = await request.validateUsing(workPreferencesValidator)
    const { minPay, availableFrom, ...answers } = toAnswers(data)
    await CandidatePreference.updateOrCreate(
      { userId: auth.user!.id },
      {
        ...answers,
        openToWork: data.openToWork ?? false,
        availableFrom: availableFrom ? DateTime.fromISO(availableFrom) : null,
        minPay: minPay?.amount ?? null,
        minPayCurrency: minPay?.currency ?? null,
        minPayPeriod: minPay?.period ?? null,
      }
    )
    session.flash('success', 'Work preferences saved.')
    return response.redirect().back()
  }
}
