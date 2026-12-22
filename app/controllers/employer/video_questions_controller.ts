import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import VideoQuestionSet from '#models/video_question_set'
import { findApplication } from '#controllers/employer/applicants_controller'
import { audit } from '#services/audit'
import { VideoRefused, askForVideo } from '#services/video_answer_service'
import { DEFAULT_VIDEO_QUESTIONS } from '#domain/video_answer'
import { videoQuestionsValidator } from '#validators/video_answer'

/**
 * The employer's side of the video answers: the questions of an advert and
 * asking an applicant. The answers are on the application.
 */
export default class VideoQuestionsController {
  async edit({ inertia, params, company }: HttpContext) {
    const job = await findJob(company.id, params.id)
    const set = await VideoQuestionSet.findBy('jobId', job.id)
    return inertia.render('employer/jobs/video_questions', {
      job: { id: job.id, title: job.title },
      saved: set !== null,
      introduction: set?.introduction ?? null,
      questions: set?.questions ?? DEFAULT_VIDEO_QUESTIONS,
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, params, company, session } = ctx
    const job = await findJob(company.id, params.id)
    // Checked by hand: the default puts the whole form into the session,
    // which is a cookie and too small for it. The page keeps what was typed.
    const [error, data] = await videoQuestionsValidator.tryValidate(request.all())
    if (error) {
      const messages = error.messages as Array<{ field: string; message: string }>
      session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
      return response.redirect().toPath(`/employer/jobs/${job.id}/video-questions`)
    }
    await VideoQuestionSet.updateOrCreate(
      { jobId: job.id },
      {
        introduction: data.introduction ?? null,
        questions: data.questions.map(({ prompt, seconds }) => ({ prompt, seconds })),
      }
    )
    await audit(ctx, 'video.questions', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, questions: data.questions.length },
    })
    session.flash('success', 'Questions saved. Applicants who were asked already keep theirs.')
    return response.redirect().toPath(`/employer/jobs/${job.id}/video-questions`)
  }

  async ask(ctx: HttpContext) {
    const { params, response, company, auth, session } = ctx
    const application = await findApplication(company.id, params.id)
    try {
      const { again } = await askForVideo(application, auth.user!)
      await audit(ctx, again ? 'video.ask_again' : 'video.ask', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId },
      })
      session.flash('success', `${application.candidateName} gets your questions by email.`)
    } catch (error) {
      if (!(error instanceof VideoRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().toPath(`/employer/applications/${application.id}`)
  }
}

function findJob(companyId: number, id: unknown) {
  return Job.query()
    .where('company_id', companyId)
    .where('id', Number(id) || 0)
    .firstOrFail()
}
