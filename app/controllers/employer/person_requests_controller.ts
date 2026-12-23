import type { HttpContext } from '@adonisjs/core/http'
import { findApplication } from '#controllers/employer/applicants_controller'
import { audit } from '#services/audit'
import { InterviewRefused } from '#services/interview_service'
import { answerPerson } from '#services/person_requests'
import { personAnswerValidator } from '#validators/adjustments'

/** The team answers an applicant who would rather talk to a person. */
export default class PersonRequestsController {
  async answer(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const application = await findApplication(company.id, params.id)
    const { answer } = await request.validateUsing(personAnswerValidator)
    try {
      await answerPerson(application, answer)
      await audit(ctx, 'interview.person_answer', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId, answer },
      })
      session.flash('success', `${application.candidateName} gets an email with your answer.`)
    } catch (error) {
      if (!(error instanceof InterviewRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/employer/applications/${application.id}`)
  }
}
