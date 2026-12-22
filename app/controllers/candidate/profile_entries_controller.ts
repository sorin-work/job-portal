import type { HttpContext } from '@adonisjs/core/http'
import type { SkillLevel } from '#domain/profile'
import { educationValidator, experienceValidator, skillValidator } from '#validators/profile'
import {
  ProfileRefused,
  addEducation,
  addExperience,
  addSkill,
  removeEducation,
  removeExperience,
  removeSkill,
  updateEducation,
  updateExperience,
  updateSkill,
} from '#services/profile_service'

/**
 * Skills, experience and education, one entry at a time. The service finds
 * entries through the signed-in candidate, so other ids are a 404.
 */
export default class ProfileEntriesController {
  async addSkill(ctx: HttpContext) {
    const { level, ...data } = await ctx.request.validateUsing(skillValidator)
    return save(ctx, 'Skill added.', (userId) =>
      addSkill(userId, { ...data, level: level as SkillLevel | undefined })
    )
  }

  async updateSkill(ctx: HttpContext) {
    const { level, ...data } = await ctx.request.validateUsing(skillValidator)
    return save(ctx, 'Skill saved.', (userId, id) =>
      updateSkill(userId, id, { ...data, level: level as SkillLevel | undefined })
    )
  }

  async removeSkill(ctx: HttpContext) {
    return save(ctx, 'Skill removed.', removeSkill)
  }

  async addExperience(ctx: HttpContext) {
    const data = await ctx.request.validateUsing(experienceValidator)
    return save(ctx, 'Job added.', (userId) => addExperience(userId, data))
  }

  async updateExperience(ctx: HttpContext) {
    const data = await ctx.request.validateUsing(experienceValidator)
    return save(ctx, 'Job saved.', (userId, id) => updateExperience(userId, id, data))
  }

  async removeExperience(ctx: HttpContext) {
    return save(ctx, 'Job removed.', removeExperience)
  }

  async addEducation(ctx: HttpContext) {
    const data = await ctx.request.validateUsing(educationValidator)
    return save(ctx, 'Education added.', (userId) => addEducation(userId, data))
  }

  async updateEducation(ctx: HttpContext) {
    const data = await ctx.request.validateUsing(educationValidator)
    return save(ctx, 'Education saved.', (userId, id) => updateEducation(userId, id, data))
  }

  async removeEducation(ctx: HttpContext) {
    return save(ctx, 'Education removed.', removeEducation)
  }
}

/**
 * Runs the change and goes back to the profile, with the message or with
 * what is wrong next to its field.
 */
async function save(
  { auth, params, response, session }: HttpContext,
  message: string,
  change: (userId: number, id: number) => Promise<unknown>
) {
  try {
    await change(auth.getUserOrFail().id, Number(params.id) || 0)
    session.flash('success', message)
  } catch (error) {
    if (!(error instanceof ProfileRefused)) throw error
    session.flashErrors({ [error.field]: error.message })
  }
  return response.redirect().back()
}
