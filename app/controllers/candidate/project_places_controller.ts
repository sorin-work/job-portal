import type { HttpContext } from '@adonisjs/core/http'
import { serializePlace } from '#presenters/project_presenter'
import { startForPerson } from '#presenters/project_start_presenter'
import {
  ProjectRefused,
  acceptPlace,
  declinePlace,
  findPlace,
  leaveProject,
} from '#services/project_places'

/** The page on which somebody answers the offer of a place, and can leave later. */
export default class ProjectPlacesController {
  async show({ inertia, params, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const person = await findPlace(user.id, params.id)
    return inertia.render('candidate/project_place', {
      place: await serializePlace(person, user),
      start: await startForPerson(person, user),
    })
  }

  async accept(ctx: HttpContext) {
    const { request, auth, session } = ctx
    return answer(ctx, async (id) => {
      const stamp = String(request.input('stamp') ?? '')
      const got = await acceptPlace(auth.getUserOrFail(), id, stamp)
      session.flash(
        'success',
        got === 'placed'
          ? 'You have a place. The company sees your yes and gets in touch with you about the rest.'
          : 'You have no place yet: when your yes arrived, all of them were taken. You are on the waiting list now.'
      )
    })
  }

  async decline(ctx: HttpContext) {
    return answer(ctx, async (id) => {
      await declinePlace(ctx.auth.getUserOrFail(), id)
      ctx.session.flash('success', 'You said no. The company sees that and nothing else.')
    })
  }

  async leave(ctx: HttpContext) {
    return answer(ctx, async (id) => {
      const had = await leaveProject(ctx.auth.getUserOrFail(), id)
      ctx.session.flash(
        'success',
        had === 'waiting'
          ? 'You are not on the waiting list any more.'
          : 'You have left the project. The company sees that a place is open.'
      )
    })
  }
}

async function answer(
  { params, response, session }: HttpContext,
  work: (id: number) => Promise<void>
) {
  const id = Number(params.id) || 0
  try {
    await work(id)
  } catch (error) {
    if (!(error instanceof ProjectRefused)) throw error
    session.flash('error', error.message)
  }
  return response.redirect().toPath(`/project-places/${id}`)
}
