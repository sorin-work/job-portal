import type { HttpContext } from '@adonisjs/core/http'
import { errors } from '@adonisjs/core'
import { parsePage } from '#domain/paging'
import { answerRefusals, problemsByField, readReview } from '#controllers/work_reviews_http'
import {
  ownWorkCard,
  serializeOpenReview,
  serializeOwnWork,
} from '#presenters/work_check_presenter'
import { findPlace } from '#services/project_places'
import { ReviewRefused, answerReview, findOpenReview } from '#services/work_review_service'
import { replyValidator } from '#validators/work_checks'

/** For somebody with a place: what was said about their work, and reviewing that of others. */
export default class WorkReviewsController {
  async show(ctx: HttpContext) {
    const { inertia, request } = ctx
    const person = await find(ctx)
    return inertia.render(
      'candidate/project_work',
      await serializeOwnWork(person, parsePage(request.input('page')))
    )
  }

  async answer(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const person = await find(ctx)
    const back = () => response.redirect().back()
    const [error, data] = await replyValidator.tryValidate(request.all())
    if (error) {
      session.flashErrors(problemsByField(error.messages))
      return back()
    }
    try {
      await answerReview(person, Number(params.reviewId), data.reply)
      session.flash('success', 'Your answer is saved. The company reads it next to the remarks.')
    } catch (refusal) {
      if (!(refusal instanceof ReviewRefused)) throw refusal
      session.flash('error', refusal.message)
    }
    return back()
  }

  async review(ctx: HttpContext) {
    const { inertia, params, response, session } = ctx
    const person = await find(ctx)
    const url = `/project-places/${person.id}/work`
    const review = await findOpenReview(person.project, { personId: person.id }, params.reviewId)
    if (!review) {
      session.flash('error', 'This review is sent already, or it is not yours.')
      return response.redirect().toPath(url)
    }
    return inertia.render('candidate/project_review', {
      ...(await serializeOpenReview(person.project, review)),
      back: url,
    })
  }

  async send(ctx: HttpContext) {
    const { params } = ctx
    const person = await find(ctx)
    const back = `/project-places/${person.id}/work`
    return answerRefusals(ctx, back, `${back}/reviews/${params.reviewId}`, () =>
      readReview(ctx, person.project, { personId: person.id }, Number(params.reviewId))
    )
  }
}

/** The place of whoever is signed in, and a 404 where nothing is checked. */
async function find({ auth, params }: HttpContext) {
  const person = await findPlace(auth.getUserOrFail().id, params.id)
  if (!(await ownWorkCard(person))) throw new errors.E_ROUTE_NOT_FOUND(['GET', 'work'])
  return person
}
