import type { HttpContext } from '@adonisjs/core/http'
import InterviewGuide from '#models/interview_guide'
import InterviewKit from '#models/interview_kit'
import Job from '#models/job'
import { DEFAULT_KIT, kitFromGuide, kitProblem } from '#domain/interview_kit'
import { audit } from '#services/audit'
import { interviewKitValidator } from '#validators/interview_kit'

/** What people ask applicants of an advert about. The forms are on the application. */
export default class InterviewKitsController {
  async edit({ inertia, params, company }: HttpContext) {
    const job = await findJob(company.id, params.id)
    const kit = await InterviewKit.findBy('jobId', job.id)
    const guide = await InterviewGuide.findBy('jobId', job.id)
    return inertia.render('employer/jobs/interview_kit', {
      job: { id: job.id, title: job.title },
      saved: kit !== null,
      topics: kit?.topics ?? DEFAULT_KIT,
      // To start from. A copy: neither follows the other afterwards.
      guide: guide && kitFromGuide(guide.topics),
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, params, company, session } = ctx
    const job = await findJob(company.id, params.id)
    const page = `/employer/jobs/${job.id}/interview-kit`
    // Checked by hand: the default puts the whole form into the session,
    // which is a cookie and too small for it. The page keeps what was typed.
    const [error, data] = await interviewKitValidator.tryValidate(request.all())
    if (error) {
      const messages = error.messages as Array<{ field: string; message: string }>
      session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
      return response.redirect().toPath(page)
    }
    const problem = kitProblem(data.topics)
    if (problem) {
      session.flashErrors({ topics: problem })
      return response.redirect().toPath(page)
    }

    await InterviewKit.updateOrCreate(
      { jobId: job.id },
      {
        topics: data.topics.map(({ title, lookFor, questions }) => ({
          title,
          lookFor: lookFor ?? null,
          questions: questions ?? [],
        })),
      }
    )
    await audit(ctx, 'interview.kit', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, topics: data.topics.length },
    })
    session.flash('success', 'Kit saved. Forms that were begun before keep the topics they had.')
    return response.redirect().toPath(page)
  }
}

function findJob(companyId: number, id: unknown) {
  return Job.query()
    .where('company_id', companyId)
    .where('id', Number(id) || 0)
    .firstOrFail()
}
