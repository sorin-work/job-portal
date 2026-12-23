import type { HttpContext } from '@adonisjs/core/http'
import { sendAgreement } from '#controllers/employer/start_lists_controller'
import ProjectAgreement from '#models/project_agreement'
import ProjectDocument from '#models/project_document'
import { printedAgreement, stepForPerson } from '#presenters/project_start_presenter'
import { ProjectRefused, findPlace } from '#services/project_places'
import { confirmReading, handIn, signStep, takeBack, tickForPerson } from '#services/start_answers'
import { DocumentRejected, sendDocument } from '#services/start_files'
import {
  documentValidator,
  readStepValidator,
  signStepValidator,
  tickValidator,
} from '#validators/project_start'

/** What somebody with a place does before the start. Finds only their own. */
export default class StartStepsController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const person = await findPlace(user.id, params.id)
    const page = await stepForPerson(person, Number(params.stepId), user)
    // Taken off the list, or the place has ended: that page says what is so.
    if (!page || page.step.kind === 'test' || page.step.kind === 'todo') {
      return response.redirect().toPath(`/project-places/${person.id}`)
    }
    return inertia.render('candidate/start_step', page)
  }

  async read(ctx: HttpContext) {
    const { revision } = await ctx.request.validateUsing(readStepValidator)
    return answer(ctx, 'list', (user, place, step) => confirmReading(user, place, step, revision))
  }

  async sign(ctx: HttpContext) {
    const { name, hash } = await ctx.request.validateUsing(signStepValidator)
    return answer(ctx, 'list', async (user, place, step) => {
      await signStep(user, place, step, { name, hash })
      ctx.session.flash('success', 'Signed. You can print it from here at any time.')
    })
  }

  async tick(ctx: HttpContext) {
    const { done } = await ctx.request.validateUsing(tickValidator)
    return answer(ctx, 'list', (user, place, step) => tickForPerson(user, place, step, done))
  }

  async handIn(ctx: HttpContext) {
    const { document } = await ctx.request.validateUsing(documentValidator)
    return answer(ctx, 'step', async (user, place, step) => {
      await handIn(user, place, step, document)
      ctx.session.flash('success', 'Handed in. The company looks at it next.')
    })
  }

  async takeBack(ctx: HttpContext) {
    return answer(ctx, 'step', async (user, place, step) => {
      await takeBack(user, place, step)
      ctx.session.flash('success', 'Your document is deleted.')
    })
  }

  async document({ params, auth, response }: HttpContext) {
    const person = await findPlace(auth.getUserOrFail().id, params.id)
    const document = await ProjectDocument.query()
      .where({ id: Number(params.documentId) || 0, person_id: person.id })
      .firstOrFail()
    return sendDocument(document, response)
  }

  async agreement(ctx: HttpContext) {
    const agreement = await findOwn(ctx)
    return ctx.inertia.render(
      'agreements/print',
      printedAgreement(agreement, `/project-places/${agreement.personId}`)
    )
  }

  async record(ctx: HttpContext) {
    return sendAgreement(await findOwn(ctx), ctx.response)
  }
}

async function findOwn({ params, auth }: HttpContext) {
  const person = await findPlace(auth.getUserOrFail().id, params.id)
  return ProjectAgreement.query()
    .where({ id: Number(params.agreementId) || 0, person_id: person.id })
    .firstOrFail()
}

/** Runs the work and goes back to the list, or to the page of the step. */
async function answer(
  { params, auth, response, session }: HttpContext,
  to: 'list' | 'step',
  work: (
    user: ReturnType<HttpContext['auth']['getUserOrFail']>,
    place: number,
    step: number
  ) => Promise<unknown>
) {
  const place = Number(params.id)
  const step = Number(params.stepId)
  const page = `/project-places/${place}`
  try {
    await work(auth.getUserOrFail(), place, step)
  } catch (error) {
    if (error instanceof DocumentRejected) session.flashErrors({ document: error.message })
    else if (error instanceof ProjectRefused) session.flash('error', error.message)
    else throw error
    // The step answers with the list when it is not there any more.
    return response.redirect().toPath(`${page}/steps/${step}`)
  }
  return response.redirect().toPath(to === 'list' ? page : `${page}/steps/${step}`)
}
