import type { HttpContext } from '@adonisjs/core/http'
import type Project from '#models/project'
import ProjectAgreement from '#models/project_agreement'
import ProjectStep from '#models/project_step'
import { parsePage } from '#domain/paging'
import { START_FILTERS, isText, type StartFilter } from '#domain/project_start'
import {
  agreementsPage,
  printedAgreement,
  startPage,
  stepForm,
} from '#presenters/project_start_presenter'
import { audit } from '#services/audit'
import { identityProvider } from '#services/identity/registry'
import { ProjectRefused } from '#services/project_places'
import { findProject } from '#services/project_service'
import { addStep, moveStep, removeStep, updateStep } from '#services/start_steps'
import {
  moveStepValidator,
  newStepValidator,
  plainStepValidator,
  textStepValidator,
} from '#validators/project_start'

/** The list of a project: who is where, its steps, and what was signed. */
export default class StartListsController {
  async show({ inertia, params, request, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const wanted = request.input('show')
    const filter = Object.hasOwn(START_FILTERS, wanted ?? '') ? (wanted as StartFilter) : 'all'
    const page = parsePage(request.input('page'))
    return inertia.render('employer/projects/start', await startPage(project, filter, page))
  }

  async create({ inertia, params, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    return inertia.render('employer/projects/start_step', {
      ...(await stepForm(project, null)),
      identityChecks: identityProvider() !== null,
    })
  }

  async store(ctx: HttpContext) {
    const { params, response, session, company, auth } = ctx
    const project = await findProject(company.id, params.id)
    const back = `/employer/projects/${project.id}/start`
    const data = await read(ctx, newStepValidator)
    if (!data) return response.redirect().toPath(`${back}/steps/new`)
    try {
      const { step, spared } = await addStep(
        project,
        auth.user!,
        {
          kind: data.kind,
          title: data.title,
          body: data.body ?? null,
          skillTestId: data.kind === 'test' ? data.skillTestId! : null,
          tickedBy: data.kind === 'todo' ? data.tickedBy! : null,
        },
        data.forReady
      )
      await record(ctx, 'project.step_add', project, step)
      session.flash(
        'success',
        spared
          ? `Added. ${spared === 1 ? 'One person was' : `${spared} people were`} ready already and do not have to do it.`
          : 'Added. Whoever had nothing left to do gets an email.'
      )
    } catch (error) {
      refuse(ctx, error)
      return response.redirect().toPath(`${back}/steps/new`)
    }
    return response.redirect().toPath(back)
  }

  async edit({ inertia, params, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const step = await findStep(project, params.stepId)
    return inertia.render('employer/projects/start_step', {
      ...(await stepForm(project, step)),
      identityChecks: identityProvider() !== null,
    })
  }

  async update(ctx: HttpContext) {
    const { params, response, session, company } = ctx
    const project = await findProject(company.id, params.id)
    const found = await findStep(project, params.stepId)
    const back = `/employer/projects/${project.id}/start`
    const form = `${back}/steps/${found.id}/edit`
    const data = await read(ctx, isText(found.kind) ? textStepValidator : plainStepValidator)
    if (!data) return response.redirect().toPath(form)
    try {
      const { step, again } = await updateStep(
        project,
        found.id,
        { title: data.title, body: data.body ?? null },
        { revision: data.revision, again: data.again }
      )
      await record(ctx, 'project.step_update', project, step, { again })
      session.flash(
        'success',
        again
          ? `Saved. ${again === 1 ? 'One person has' : `${again} people have`} to go through the new text.`
          : 'Saved.'
      )
    } catch (error) {
      refuse(ctx, error)
      return response.redirect().toPath(form)
    }
    return response.redirect().toPath(back)
  }

  async destroy(ctx: HttpContext) {
    const { params, company, session } = ctx
    const project = await findProject(company.id, params.id)
    return this.#change(ctx, project, async () => {
      const step = await removeStep(project, Number(params.stepId))
      await record(ctx, 'project.step_remove', project, step)
      session.flash(
        'success',
        step.kind === 'sign'
          ? 'Taken off the list. What was signed stays under "Everything signed".'
          : 'Taken off the list.'
      )
    })
  }

  async move(ctx: HttpContext) {
    const { params, request, company } = ctx
    const project = await findProject(company.id, params.id)
    const { direction } = await request.validateUsing(moveStepValidator)
    return this.#change(ctx, project, () =>
      moveStep(project, Number(params.stepId), direction === 'up' ? -1 : 1)
    )
  }

  async agreements({ inertia, params, request, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const page = parsePage(request.input('page'))
    return inertia.render('employer/projects/agreements', await agreementsPage(project, page))
  }

  async agreement({ inertia, params, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const agreement = await findAgreement(project, params.agreementId)
    return inertia.render(
      'agreements/print',
      printedAgreement(agreement, `/employer/projects/${project.id}/start/agreements`)
    )
  }

  async record({ params, response, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    return sendAgreement(await findAgreement(project, params.agreementId), response)
  }

  async #change(ctx: HttpContext, project: Project, work: () => Promise<void>) {
    try {
      await work()
    } catch (error) {
      if (!(error instanceof ProjectRefused)) throw error
      ctx.session.flash('error', error.message)
    }
    return ctx.response.redirect().toPath(`/employer/projects/${project.id}/start`)
  }
}

function findStep(project: Project, id: unknown) {
  return ProjectStep.query()
    .where({ project_id: project.id, id: Number(id) || 0 })
    .preload('skillTest')
    .firstOrFail()
}

function findAgreement(project: Project, id: unknown) {
  return ProjectAgreement.query()
    .where({ project_id: project.id, id: Number(id) || 0 })
    .firstOrFail()
}

/** To the letter, so that anybody can work out its hash. */
export function sendAgreement(agreement: ProjectAgreement, response: HttpContext['response']) {
  response.header('content-type', 'application/json; charset=utf-8')
  response.header('content-disposition', `attachment; filename="signed-${agreement.id}.json"`)
  response.header('cache-control', 'private, no-store')
  return response.send(agreement.record)
}

/**
 * The form, or null after putting what is wrong with it into the session. By
 * hand, because the default puts the whole form there as well, and a text is
 * too long for a cookie. The page keeps what was typed.
 */
async function read<Form>(
  { request, session }: HttpContext,
  validator: { tryValidate: (data: unknown) => Promise<[{ messages: any }, null] | [null, Form]> }
): Promise<Form | null> {
  const [error, data] = await validator.tryValidate(request.all())
  if (!error) return data
  const messages = error.messages as Array<{ field: string; message: string }>
  session.flashErrors(Object.fromEntries(messages.map((one) => [one.field, one.message])))
  return null
}

function refuse({ session }: HttpContext, error: unknown) {
  if (!(error instanceof ProjectRefused)) throw error
  if (error.field) session.flashErrors({ [error.field]: error.message })
  else session.flash('error', error.message)
}

function record(
  ctx: HttpContext,
  action: `project.step_${'add' | 'update' | 'remove'}`,
  project: Project,
  step: ProjectStep,
  meta: Record<string, unknown> = {}
) {
  return audit(ctx, action, {
    companyId: ctx.company.id,
    subject: { type: 'project', id: project.id },
    meta: { title: project.title, step: step.title, ...meta },
  })
}
