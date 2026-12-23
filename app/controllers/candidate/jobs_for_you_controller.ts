import type { HttpContext } from '@adonisjs/core/http'
import { serializeJobCard } from '#presenters/job_presenter'
import { jobsForCandidate } from '#services/match_service'
import { meaningChoice } from '#services/meaning/tracking'

/**
 * "Jobs for you": the open adverts that fit the signed-in candidate's
 * profile best, each with the reasons.
 */
export default class JobsForYouController {
  async index({ inertia, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const { hasSkills, jobs } = await jobsForCandidate(user.id)
    return inertia.render('candidate/for_you', {
      hasSkills,
      jobs: jobs.map(({ job, match, byMeaning }) => ({
        ...serializeJobCard(job),
        match,
        ...(byMeaning ? { byMeaning } : {}),
      })),
      meaning: await meaningChoice(user.id),
    })
  }
}
