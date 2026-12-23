import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import { parseJobRef } from '#domain/job_ref'
import { askMachine, findOpenAdvert } from '#services/advert_answer_service'
import { QuestionRefused, askTeam, takeBack } from '#services/advert_question_service'
import { questionValidator } from '#validators/advert_question'

/** Questions of whoever reads an advert: to a model without an account, to the team with one. */
export default class AdvertQuestionsController {
  /**
   * Answers JSON to the page, which stays open meanwhile. Nothing about the
   * visitor is stored, and of the question only a hash.
   */
  async ask({ params, request, response, auth }: HttpContext) {
    const id = parseJobRef(String(params.ref))?.id ?? 0
    const gone = () =>
      response.notFound({ message: 'This advert takes no questions any more. Reload the page.' })
    const job = await findOpenAdvert(id)
    if (!job) return gone()
    const { question } = await request.validateUsing(questionValidator)
    const says = await askMachine(job, question, auth.user ?? null)
    // It can take a minute, and a moderator may have been quicker.
    return (await findOpenAdvert(id)) ? says : gone()
  }

  async store({ params, request, response, auth, session }: HttpContext) {
    const ref = parseJobRef(String(params.ref))
    const job = ref && (await Job.query().where('id', ref.id).preload('company').first())
    if (!job || job.status === 'draft' || job.hiddenAt || job.company.isSuspended) {
      return response.abort('Not found', 404)
    }
    const back = () => response.redirect().toPath(job.path)

    // By hand, because the default puts the text into the session cookie.
    const [error, data] = await questionValidator.tryValidate(request.all())
    if (error) {
      session.flash('error', (error.messages as Array<{ message: string }>)[0].message)
      return back()
    }
    try {
      await askTeam(job.id, auth.user!, data.question)
      session.flash('success', 'Sent to the team. You get an email when they answer.')
    } catch (problem) {
      if (!(problem instanceof QuestionRefused)) throw problem
      session.flash('error', problem.message)
    }
    return back()
  }

  async destroy({ params, response, auth, session }: HttpContext) {
    const ref = parseJobRef(String(params.ref))
    if (!ref || !(await takeBack(ref.id, auth.user!, Number(params.id)))) {
      return response.abort('Not found', 404)
    }
    session.flash('success', 'Your question is deleted.')
    return response.redirect().back()
  }
}
