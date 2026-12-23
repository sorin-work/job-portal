import type { HttpContext } from '@adonisjs/core/http'
import PublishedAnswer from '#models/published_answer'
import type { AuditAction } from '#domain/audit'
import { questionsForTeam } from '#presenters/advert_question_presenter'
import { QuestionRefused, answerQuestion, setAside } from '#services/advert_question_service'
import { audit } from '#services/audit'
import { findAdvert } from '#services/team_scope'
import {
  machineSwitchValidator,
  publishedAnswerValidator,
  teamAnswerValidator,
} from '#validators/advert_question'

type Validator<Data> = {
  tryValidate: (data: unknown) => Promise<[{ messages: unknown }, null] | [null, Data]>
}

/** Questions about an advert for its team, which does not learn whose they are. */
export default class AdvertQuestionsController {
  async index(ctx: HttpContext) {
    const job = await findAdvert(ctx, ctx.params.id)
    await job.load('company')
    return ctx.inertia.render('employer/jobs/questions', await questionsForTeam(job))
  }

  async ai(ctx: HttpContext) {
    const job = await findAdvert(ctx, ctx.params.id)
    const { on } = await ctx.request.validateUsing(machineSwitchValidator)
    await job.merge({ aiAnswers: on }).save()
    await this.#log(ctx, 'job.ai_answers', job, { on })
    ctx.session.flash(
      'success',
      on
        ? 'Visitors get an answer from the AI model first.'
        : 'Saved. All questions come to you now.'
    )
    return this.#page(ctx, job.id)
  }

  async answer(ctx: HttpContext) {
    const job = await findAdvert(ctx, ctx.params.id)
    const data = await this.#read(ctx, teamAnswerValidator)
    if (!data) return this.#page(ctx, job.id)
    const publishAs = data.publish ? data.question! : null
    const id = Number(ctx.params.questionId)
    const done = await this.#try(ctx, () =>
      answerQuestion(job.id, id, ctx.auth.user!, { answer: data.answer, publishAs })
    )
    if (done) {
      const meta = { question: id, published: publishAs !== null }
      await this.#log(ctx, 'job.question_answer', job, meta)
      ctx.session.flash(
        'success',
        publishAs === null
          ? 'Answered. Whoever asked gets an email.'
          : 'Answered, and it stands on the advert. Whoever asked gets an email.'
      )
    }
    return this.#page(ctx, job.id)
  }

  async setAside(ctx: HttpContext) {
    const job = await findAdvert(ctx, ctx.params.id)
    const id = Number(ctx.params.questionId)
    if (await this.#try(ctx, () => setAside(job.id, id))) {
      await this.#log(ctx, 'job.question_set_aside', job, { question: id })
      ctx.session.flash('success', 'Set aside. Whoever asked sees that there will be no answer.')
    }
    return this.#page(ctx, job.id)
  }

  async update(ctx: HttpContext) {
    const job = await findAdvert(ctx, ctx.params.id)
    const published = await this.#published(job.id, ctx.params.answerId)
    const data = await this.#read(ctx, publishedAnswerValidator)
    if (!data) return this.#page(ctx, job.id)
    await published.merge(data).save()
    await this.#log(ctx, 'job.answer_update', job, { answer: published.id })
    ctx.session.flash('success', 'Changed on the advert.')
    return this.#page(ctx, job.id)
  }

  async destroy(ctx: HttpContext) {
    const job = await findAdvert(ctx, ctx.params.id)
    const published = await this.#published(job.id, ctx.params.answerId)
    await published.delete()
    await this.#log(ctx, 'job.answer_remove', job, { answer: published.id })
    ctx.session.flash('success', 'It does not stand on the advert any more.')
    return this.#page(ctx, job.id)
  }

  #published(jobId: number, id: unknown) {
    return PublishedAnswer.query()
      .where({ id: Number(id), job_id: jobId })
      .firstOrFail()
  }

  /** By hand: the default puts the texts into the session cookie. The page keeps what was typed. */
  async #read<Data>({ request, session }: HttpContext, validator: Validator<Data>) {
    const [error, data] = await validator.tryValidate(request.all())
    if (!error) return data
    const messages = error.messages as Array<{ field: string; message: string }>
    session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
    return null
  }

  async #try({ session }: HttpContext, work: () => Promise<void>) {
    try {
      await work()
      return true
    } catch (problem) {
      if (!(problem instanceof QuestionRefused)) throw problem
      session.flash('error', problem.message)
      return false
    }
  }

  #page({ response }: HttpContext, jobId: number) {
    return response.redirect().toPath(`/employer/jobs/${jobId}/questions`)
  }

  #log(
    ctx: HttpContext,
    action: AuditAction,
    job: { id: number; title: string },
    meta: Record<string, unknown>
  ) {
    return audit(ctx, action, {
      companyId: ctx.company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, ...meta },
    })
  }
}
