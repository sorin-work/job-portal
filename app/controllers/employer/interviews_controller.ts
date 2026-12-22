import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import InterviewGuide from '#models/interview_guide'
import { findApplication } from '#controllers/employer/applicants_controller'
import { audit } from '#services/audit'
import { InterviewRefused, invite } from '#services/interview_service'
import { nextTurn } from '#services/interviewer'
import { LlmError, errorOfBlock, llmBlock } from '#services/llm/index'
import { DEFAULT_GUIDE, guideProblem } from '#domain/interview'
import { interviewGuideValidator, interviewTrialValidator } from '#validators/interview'

/**
 * The employer's side of the interviews: the guide of an advert, a trial run
 * of it, and inviting an applicant. The transcript is on the application.
 */
export default class InterviewsController {
  async edit({ inertia, params, company }: HttpContext) {
    const job = await this.#findJob(company.id, params.id)
    const guide = await InterviewGuide.findBy('jobId', job.id)
    const block = await llmBlock('interview', { companyId: company.id })
    return inertia.render('employer/jobs/interview', {
      job: { id: job.id, title: job.title },
      saved: guide !== null,
      available: block !== 'unavailable',
      paused: block === 'budget',
      guide: {
        ...(guide?.copy() ?? DEFAULT_GUIDE),
        enabled: guide?.enabled ?? false,
        inviteEveryone: guide?.inviteEveryone ?? false,
      },
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, params, company, session } = ctx
    const job = await this.#findJob(company.id, params.id)
    // Checked by hand: the default puts the whole form into the session,
    // which is a cookie and too small for it. The page keeps what was typed.
    const [error, data] = await interviewGuideValidator.tryValidate(request.all())
    const problem = data ? guideProblem(data) : null
    if (error || problem) {
      session.flashErrors(
        error
          ? Object.fromEntries(
              (error.messages as Array<{ field: string; message: string }>).map((m) => [
                m.field,
                m.message,
              ])
            )
          : { maxQuestions: problem! }
      )
      return response.redirect().toPath(`/employer/jobs/${job.id}/interview`)
    }

    const guide = await InterviewGuide.updateOrCreate(
      { jobId: job.id },
      {
        enabled: data.enabled ?? false,
        inviteEveryone: data.inviteEveryone ?? false,
        introduction: data.introduction ?? null,
        topics: data.topics.map(({ title, lookFor }) => ({ title, lookFor: lookFor ?? null })),
        minutes: data.minutes,
        maxQuestions: data.maxQuestions,
      }
    )
    await audit(ctx, 'interview.guide', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, enabled: guide.enabled, everyone: guide.inviteEveryone },
    })
    session.flash(
      'success',
      guide.enabled
        ? 'Interview saved. Interviews that have started keep the topics they started with.'
        : 'Interview saved. It is switched off, so nobody can be invited.'
    )
    return response.redirect().toPath(`/employer/jobs/${job.id}/interview`)
  }

  async trial({ inertia, params, company, response, session }: HttpContext) {
    const job = await this.#findJob(company.id, params.id)
    const guide = await InterviewGuide.findBy('jobId', job.id)
    const block = await llmBlock('interview', { companyId: company.id })
    if (!guide || block) {
      session.flash('error', guide ? errorOfBlock(block!).message : 'Save the interview first.')
      return response.redirect().toPath(`/employer/jobs/${job.id}/interview`)
    }
    return inertia.render('employer/jobs/interview_trial', {
      job: { id: job.id, title: job.title },
      company: company.name,
      guide: guide.copy(),
    })
  }

  /**
   * One step of a trial run. The browser keeps the conversation and sends it
   * along; nothing is stored, so no trial can be mistaken for a candidate.
   */
  async trialTurn({ request, params, company, response }: HttpContext) {
    const job = await this.#findJob(company.id, params.id)
    const guide = await InterviewGuide.findByOrFail('jobId', job.id)
    const { exchanges } = await request.validateUsing(interviewTrialValidator)
    try {
      const turn = await nextTurn(
        { job, guide: guide.copy(), exchanges, secondsLeft: guide.minutes * 60 },
        { companyId: company.id }
      )
      return turn.kind === 'end'
        ? { question: null }
        : { question: { topic: turn.topic, followUp: turn.followUp, body: turn.text } }
    } catch (error) {
      if (!(error instanceof LlmError)) throw error
      return response.status(503).send({ error: error.message })
    }
  }

  async invite(ctx: HttpContext) {
    const { params, response, company, auth, session } = ctx
    const application = await findApplication(company.id, params.id)
    try {
      const { again } = await invite(application, auth.user!)
      await audit(ctx, again ? 'interview.invite_again' : 'interview.invite', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId },
      })
      session.flash('success', `${application.candidateName} gets an invitation by email.`)
    } catch (error) {
      if (!(error instanceof InterviewRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/employer/applications/${application.id}`)
  }

  async #findJob(companyId: number, id: unknown) {
    return Job.query()
      .where('company_id', companyId)
      .where('id', Number(id) || 0)
      .firstOrFail()
  }
}
