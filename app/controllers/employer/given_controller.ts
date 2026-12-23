import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { releaseAbsentPeople } from '#services/talk_service'
import { findAdvert, findApplication } from '#services/team_scope'
import { setInterviewers, setManagers } from '#services/team_service'
import { membersValidator } from '#validators/team'

/** Giving adverts to hiring managers and applicants to interviewers. */
export default class GivenController {
  async managers(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const job = await findAdvert(ctx, params.id)
    const { members } = await request.validateUsing(membersValidator)
    const { added, taken } = await setManagers(company.id, job.id, members ?? [])
    if (added || taken) {
      if (taken) await releaseAbsentPeople(company.id)
      await audit(ctx, 'job.managers', {
        companyId: company.id,
        subject: { type: 'job', id: job.id },
        meta: { added, taken },
      })
    }
    session.flash('success', 'Saved who has this advert.')
    return response.redirect().back()
  }

  async interviewers(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const application = await findApplication(ctx, params.id)
    const { members } = await request.validateUsing(membersValidator)
    const { added, taken } = await setInterviewers(company.id, application.id, members ?? [])
    if (added || taken) {
      if (taken) await releaseAbsentPeople(company.id)
      await audit(ctx, 'application.interviewers', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId, added, taken },
      })
    }
    session.flash('success', 'Saved who sees this applicant.')
    return response.redirect().toPath(`/employer/applications/${application.id}`)
  }
}
