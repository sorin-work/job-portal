import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { IdentityProviderError } from '#services/identity/provider'
import { identityProvider } from '#services/identity/registry'
import { identityOf, refreshFor, startVerification } from '#services/identity/verification_service'

const NO_ANSWER =
  'The identity provider did not answer. Nothing is lost; please try again in a few minutes.'

export default class IdentityController {
  /**
   * Sends the candidate to the provider's own page.
   */
  async start({ inertia, request, response, auth, session }: HttpContext) {
    const provider = identityProvider()
    if (!provider) return response.notFound()

    let url: string | null
    try {
      url = await startVerification(auth.getUserOrFail(), provider)
    } catch (error) {
      if (!(error instanceof IdentityProviderError)) throw error
      logger.warn({ err: error }, 'could not start an identity check')
      session.flash('error', NO_ANSWER)
      return response.redirect('/profile')
    }

    if (!url) return response.redirect('/profile')
    // Inertia posts in the background, where a redirect to another site
    // would be followed by fetch and blocked. This answer makes the browser
    // itself go there, which also is not a form submission to another site
    // that the content security policy would stop.
    if (request.header('x-inertia')) return inertia.location(url)
    return response.redirect(url)
  }

  /**
   * Where the provider sends the browser afterwards. Anyone can open this
   * address, so it asks the provider instead of believing it.
   */
  async return({ response, auth, session }: HttpContext) {
    const provider = identityProvider()
    if (!provider) return response.notFound()
    try {
      await refreshFor(auth.user!.id, provider)
    } catch (error) {
      if (!(error instanceof IdentityProviderError)) throw error
      // The webhook brings the result; no reason to bother the candidate.
      logger.warn({ err: error }, 'could not ask about an identity check')
    }
    await flashOutcome(auth.user!.id, session)
    return response.redirect('/profile')
  }

  /**
   * "Check now" and "Compare the name again".
   */
  async refresh({ response, auth, session }: HttpContext) {
    const provider = identityProvider()
    if (!provider) return response.notFound()
    try {
      await refreshFor(auth.user!.id, provider)
      await flashOutcome(auth.user!.id, session)
    } catch (error) {
      if (!(error instanceof IdentityProviderError)) throw error
      logger.warn({ err: error }, 'could not ask about an identity check')
      session.flash('error', NO_ANSWER)
    }
    return response.redirect('/profile')
  }
}

/**
 * Good news as a message; everything else is explained on the profile.
 */
async function flashOutcome(userId: number, session: HttpContext['session']) {
  const identity = await identityOf(userId)
  if (identity?.badge?.name === 'matches') session.flash('success', 'Your identity is verified.')
}
