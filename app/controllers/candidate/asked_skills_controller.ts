import type { HttpContext } from '@adonisjs/core/http'
import { findAskedSkill, saveAskedSkill } from '#services/asked_skills'
import { ProfileRefused } from '#services/profile_service'
import { askedSkillValidator } from '#validators/profile'

/**
 * Adding one skill that an advert asks for, and going back to the advert (or
 * to the saved ones, when the address names none).
 */
export default class AskedSkillsController {
  async show(ctx: HttpContext) {
    const asked = await find(ctx)
    if (!asked) return ctx.response.notFound()
    return ctx.inertia.render('candidate/asked_skill', asked)
  }

  async store(ctx: HttpContext) {
    const { auth, request, response, session } = ctx
    const asked = await find(ctx)
    if (!asked) return response.notFound()
    const input = await request.validateUsing(askedSkillValidator)
    try {
      await saveAskedSkill(auth.getUserOrFail().id, asked, input)
    } catch (error) {
      if (!(error instanceof ProfileRefused)) throw error
      session.flashErrors({ [error.field]: error.message })
      return response.redirect().back()
    }
    session.flash('success', `${asked.name} is saved in your profile.`)
    return response.redirect().toPath(asked.advert?.path ?? '/saved')
  }
}

function find({ auth, params, request }: HttpContext) {
  return findAskedSkill(auth.getUserOrFail().id, params.slug, {
    url: request.url(true),
    advert: request.qs().advert,
  })
}
