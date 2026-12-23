import type { HttpContext } from '@adonisjs/core/http'
import type { ImportSource } from '#domain/profile'
import { currentCvImport, isInLine, reviewImport } from '#services/cv_import_service'
import {
  GITHUB_PAGE,
  belongsTogether,
  readAccount,
  startConnection,
  type PendingConnection,
} from '#services/github_import_service'
import { githubClient } from '#services/github/registry'
import {
  LINKEDIN_MAX_BYTES,
  LINKEDIN_PAGE,
  LinkedInUnreadable,
  importFromLinkedIn,
} from '#services/linkedin_import_service'
import { removeLink } from '#services/profile_links'

const PENDING = 'github_connection'
const GITHUB_OFF = 'This site is not connected with GitHub.'

/**
 * Filling in the profile from GitHub and LinkedIn. Choosing and saving is the
 * same as for the CV, see cv_import_controller.ts.
 */
export default class ProfileSourcesController {
  async github({ inertia, auth, response, session }: HttpContext) {
    const waiting = await suggestionsFrom('github', auth.getUserOrFail().id)
    const available = githubClient() !== null
    // Suggestions that are there already need no GitHub.
    if (!available && !waiting.review) {
      session.flash('error', GITHUB_OFF)
      return response.redirect().toPath('/profile')
    }
    return inertia.render('candidate/github_import', { available, ...waiting })
  }

  /** Sends the browser to GitHub. */
  async connect({ inertia, request, response, auth, session }: HttpContext) {
    const client = githubClient()
    if (!client) {
      session.flash('error', GITHUB_OFF)
      return response.redirect().toPath('/profile')
    }
    const { url, pending } = startConnection(client, auth.getUserOrFail().id)
    session.put(PENDING, pending)
    // See IdentityController.start: a redirect would be blocked.
    if (request.header('x-inertia')) return inertia.location(url)
    return response.redirect(url)
  }

  /**
   * Where GitHub sends the browser back to. Anybody can make somebody open
   * this address, so nothing happens unless it fits what is in the session.
   */
  async callback({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const pending = session.get(PENDING) as PendingConnection | undefined
    const { state, code, error } = request.qs()
    if (!belongsTogether(pending, user.id, state)) {
      session.flash(
        'error',
        'This answer from GitHub does not belong to a connection you started here. Nothing was read. Please start again.'
      )
      return response.redirect().toPath(GITHUB_PAGE)
    }
    session.forget(PENDING)

    if (typeof code !== 'string' || !code || code.length > 200) {
      session.flash(
        'error',
        error === 'access_denied'
          ? 'You did not allow it at GitHub, so nothing was read.'
          : 'GitHub sent you back without an answer. Nothing was read.'
      )
      return response.redirect().toPath(GITHUB_PAGE)
    }
    await readAccount(user.id, { code, verifier: pending.verifier })
    return response.redirect().toPath(GITHUB_PAGE)
  }

  async linkedin({ inertia, auth }: HttpContext) {
    return inertia.render('candidate/linkedin_import', {
      maxBytes: LINKEDIN_MAX_BYTES,
      ...(await suggestionsFrom('linkedin', auth.getUserOrFail().id)),
    })
  }

  /** The file goes from the request into memory and is gone afterwards. */
  async upload({ request, response, auth, session }: HttpContext) {
    try {
      await importFromLinkedIn(auth.getUserOrFail().id, await uploadedFile(request))
    } catch (error) {
      if (!(error instanceof LinkedInUnreadable)) throw error
      // The session is a cookie, so it cannot be any length.
      session.flashErrors({ archive: error.message.slice(0, 900) })
    }
    return response.redirect().toPath(LINKEDIN_PAGE)
  }

  async removeLink({ params, response, auth, session }: HttpContext) {
    if (!(await removeLink(auth.getUserOrFail().id, Number(params.id)))) return response.notFound()
    session.flash('success', 'Link removed. Applications you sent keep their copy.')
    return response.redirect().toPath('/profile')
  }
}

async function suggestionsFrom(source: ImportSource, userId: number) {
  const row = await currentCvImport(userId, source)
  return {
    current: row && {
      id: row.id,
      status: row.status,
      inLine: await isInLine(row),
      error: row.error,
    },
    review: await reviewImport(row),
  }
}

/**
 * The body parser leaves this route alone (config/bodyparser.ts), because it
 * would put the file on the disk first.
 */
async function uploadedFile({ multipart }: HttpContext['request']) {
  const chunks: Buffer[] = []
  let size = 0
  multipart?.onFile('archive', {}, async (part, reporter) => {
    for await (const chunk of part) {
      size += chunk.length
      if (size <= LINKEDIN_MAX_BYTES) chunks.push(chunk)
      // Counts towards the limit of the whole request.
      await reporter(chunk)
    }
  })
  try {
    await multipart?.process()
  } catch (error) {
    if (error.code !== 'E_REQUEST_ENTITY_TOO_LARGE') throw error
    size = Number.POSITIVE_INFINITY
  }
  if (!size) throw new LinkedInUnreadable('Choose the ZIP file from LinkedIn first.')
  if (size > LINKEDIN_MAX_BYTES) {
    throw new LinkedInUnreadable(
      `This file is larger than ${LINKEDIN_MAX_BYTES / 1024 / 1024} MB. At LinkedIn, tick only Profile, Positions, Education and Skills.`
    )
  }
  return Buffer.concat(chunks)
}
