import type { HttpContext } from '@adonisjs/core/http'
import { STAGES } from '#domain/pipeline'
import { parsePage } from '#domain/paging'
import { serializeChoice, serializePool } from '#presenters/project_presenter'
import { audit } from '#services/audit'
import { choosePeople, poolFor } from '#services/project_people'
import {
  ProjectRefused,
  countsOf,
  moveOnList,
  offerNext,
  offerPlaces,
  takeOut,
} from '#services/project_places'
import { findProject } from '#services/project_service'
import {
  nextValidator,
  offerValidator,
  positionValidator,
  takeOutValidator,
} from '#validators/project'
import type Project from '#models/project'

/** Choosing people for a project, offering them places, and the waiting list. */
export default class ProjectPeopleController {
  async index({ inertia, params, request, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const wanted = request.input('stage')
    const stage = [...STAGES, 'withdrawn', 'contact'].includes(wanted) ? wanted : null
    const everybody = request.input('show') === 'everybody'
    const choice = await choosePeople(company, project, {
      stage,
      everybody,
      page: parsePage(request.input('page')),
    })
    return inertia.render('employer/projects/people', {
      project: await summary(project),
      stage,
      everybody,
      ...serializeChoice(choice),
    })
  }

  async pool({ inertia, params, request, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const pool = await poolFor(company, project, parsePage(request.input('page')))
    return inertia.render('employer/projects/pool', {
      project: await summary(project),
      pool: serializePool(pool),
    })
  }

  /**
   * Answers with JSON: who was left out and why can be a long list, and the
   * session is a cookie.
   */
  async offer(ctx: HttpContext) {
    const { params, request, response, company, auth } = ctx
    const project = await findProject(company.id, params.id)
    const data = await request.validateUsing(offerValidator)
    const { applications = [], contacts = [], answerBy, startsOn, moreThanOpen } = data
    const chosen = applications.length + contacts.length
    if (!chosen) return response.unprocessableEntity({ error: 'Choose somebody first.' })
    try {
      const result = await offerPlaces(
        company,
        project.id,
        auth.user!,
        { applications, contacts },
        { answerBy, startsOn, moreThanOpen: !!moreThanOpen }
      )
      if (result.offered.length) {
        await record(ctx, 'project.offer', project, {
          people: result.offered.length,
          leftOut: result.leftOut.length,
        })
      }
      return result
    } catch (error) {
      if (!(error instanceof ProjectRefused)) throw error
      return response.unprocessableEntity({ error: error.message, field: error.field })
    }
  }

  async next(ctx: HttpContext) {
    const { params, request, company, auth, session } = ctx
    const project = await findProject(company.id, params.id)
    const { people, ...terms } = await request.validateUsing(nextValidator)
    return answer(ctx, project, async () => {
      const count = await offerNext(project, auth.user!, people, terms)
      await record(ctx, 'project.offer_next', project, { people: count })
      session.flash(
        'success',
        `${count === 1 ? 'The next on the list gets' : `The next ${count} on the list get`} an email with the offer.`
      )
    })
  }

  async takeOut(ctx: HttpContext) {
    const { params, request, company, auth, session } = ctx
    const project = await findProject(company.id, params.id)
    const { people, reason } = await request.validateUsing(takeOutValidator)
    return answer(ctx, project, async () => {
      const count = await takeOut(project, auth.user!, people, reason)
      await record(ctx, 'project.take_out', project, { people: count })
      session.flash(
        'success',
        `${count === 1 ? 'One person was' : `${count} people were`} taken out, and told by email.`
      )
    })
  }

  async move(ctx: HttpContext) {
    const { params, request, company, auth, session } = ctx
    const project = await findProject(company.id, params.id)
    const { position, reason } = await request.validateUsing(positionValidator)
    return answer(ctx, project, async () => {
      const { from, to } = await moveOnList(
        project,
        auth.user!,
        Number(params.personId),
        position,
        reason
      )
      if (from === to) return
      await record(ctx, 'project.reorder', project, { from, to })
      session.flash('success', `Moved from ${from} to ${to} on the waiting list.`)
    })
  }
}

async function summary(project: Project) {
  return {
    id: project.id,
    title: project.title,
    state: project.state,
    ...project.period,
    hasSkills: project.skills.length > 0,
    adverts: project.adverts.length,
    counts: await countsOf(project),
  }
}

/** Runs the work; what cannot be done goes back to the page as a message. */
async function answer(ctx: HttpContext, project: Project, work: () => Promise<void>) {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof ProjectRefused)) throw error
    ctx.session.flash('error', error.message)
  }
  return ctx.response.redirect().toPath(`/employer/projects/${project.id}`)
}

/** How many, never who: that would outlive a deleted account. */
function record(
  ctx: HttpContext,
  action: `project.${'offer' | 'offer_next' | 'take_out' | 'reorder'}`,
  project: Project,
  meta: Record<string, number>
) {
  return audit(ctx, action, {
    companyId: ctx.company.id,
    subject: { type: 'project', id: project.id },
    meta: { title: project.title, ...meta },
  })
}
