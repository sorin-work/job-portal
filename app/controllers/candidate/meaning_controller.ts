import type { HttpContext } from '@adonisjs/core/http'
import vine from '@vinejs/vine'
import { meaningOffered } from '#services/meaning/spaces'
import { setAgreed } from '#services/meaning/tracking'

const choiceValidator = vine.compile(vine.object({ agreed: vine.boolean() }))

/** A candidate's yes or no to having their profile sent to an embedding model. */
export default class MeaningController {
  async update({ request, response, auth, session }: HttpContext) {
    const { agreed } = await request.validateUsing(choiceValidator)
    // A no is always possible.
    if (agreed && !(await meaningOffered())) {
      session.flash('error', 'This site does not match by meaning right now.')
      return response.redirect().back()
    }
    await setAgreed(auth.getUserOrFail().id, agreed)
    session.flash(
      'success',
      agreed
        ? 'Switched on. It takes a minute until the first matches are here.'
        : 'Switched off. The numbers about your profile are deleted.'
    )
    return response.redirect().back()
  }
}
