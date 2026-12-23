import type { HttpContext } from '@adonisjs/core/http'
import type Project from '#models/project'
import ProjectDocument from '#models/project_document'
import type ProjectStep from '#models/project_step'
import { startOfPerson } from '#presenters/project_start_presenter'
import { audit } from '#services/audit'
import { ProjectRefused } from '#services/project_places'
import { findProject } from '#services/project_service'
import { sendDocument } from '#services/start_files'
import { checkDocument, tickForCompany, waive } from '#services/start_steps'
import { checkDocumentValidator, tickValidator, waiveValidator } from '#validators/project_start'

/** One person on the list of a project, and what the team does about them. */
export default class StartPeopleController {
  async show({ inertia, params, company, auth }: HttpContext) {
    const project = await findProject(company.id, params.id)
    return inertia.render(
      'employer/projects/start_person',
      await startOfPerson(project, params.personId, auth.user!)
    )
  }

  async tick(ctx: HttpContext) {
    const { params, request, company, auth } = ctx
    const project = await findProject(company.id, params.id)
    const { done } = await request.validateUsing(tickValidator)
    return change(ctx, project, async () => {
      const step = await tickForCompany(
        project,
        auth.user!,
        Number(params.personId),
        Number(params.stepId),
        done
      )
      await record(ctx, 'project.step_tick', project, step, { done })
    })
  }

  async waive(ctx: HttpContext) {
    const { params, request, company, auth } = ctx
    const project = await findProject(company.id, params.id)
    const { waived } = await request.validateUsing(waiveValidator)
    return change(ctx, project, async () => {
      const step = await waive(
        project,
        auth.user!,
        Number(params.personId),
        Number(params.stepId),
        waived
      )
      await record(ctx, 'project.step_waive', project, step, { needed: !waived })
    })
  }

  /** The file, for whoever may see the project right now. */
  async document({ params, response, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const document = await ProjectDocument.query()
      .where('id', Number(params.documentId) || 0)
      .whereHas('step', (step) => step.where('project_id', project.id))
      .firstOrFail()
    return sendDocument(document, response)
  }

  async check(ctx: HttpContext) {
    const { params, request, company, auth, session } = ctx
    const project = await findProject(company.id, params.id)
    const { accepted, reason } = await request.validateUsing(checkDocumentValidator)
    return change(ctx, project, async () => {
      const step = await checkDocument(project, auth.user!, Number(params.documentId), {
        accepted,
        reason: reason ?? null,
      })
      await record(ctx, 'project.document_check', project, step, { accepted })
      session.flash(
        'success',
        accepted
          ? 'Accepted.'
          : 'Not accepted. They get an email, read your reason on their page and can hand in another one. The file is deleted.'
      )
    })
  }
}

/** Back to where it was clicked: the page of the person, or the list when they are gone. */
async function change(ctx: HttpContext, project: Project, work: () => Promise<void>) {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof ProjectRefused)) throw error
    ctx.session.flash('error', error.message)
    if (!(await isThere(ctx, project))) {
      return ctx.response.redirect().toPath(`/employer/projects/${project.id}/start`)
    }
  }
  return ctx.response.redirect().back()
}

async function isThere({ params }: HttpContext, project: Project) {
  const { personId, documentId } = params
  if (personId === undefined) {
    return (await ProjectDocument.query().where('id', Number(documentId)).first()) !== null
  }
  const person = await project
    .related('people')
    .query()
    .where({ id: Number(personId), status: 'placed' })
    .first()
  return person !== null
}

/** What was decided and never about whom: the log is kept when an account is gone. */
function record(
  ctx: HttpContext,
  action: 'project.step_tick' | 'project.step_waive' | 'project.document_check',
  project: Project,
  step: ProjectStep,
  meta: Record<string, unknown>
) {
  return audit(ctx, action, {
    companyId: ctx.company.id,
    subject: { type: 'project', id: project.id },
    meta: { title: project.title, step: step.title, ...meta },
  })
}
