import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import Project from '#models/project'
import type Company from '#models/company'
import { parsePage } from '#domain/paging'
import { projectProblems, projectSkills } from '#domain/projects'
import { serializeProject, serializeProjects } from '#presenters/project_presenter'
import { workCheckCard } from '#presenters/work_check_presenter'
import { audit } from '#services/audit'
import { ProjectRefused, closeProject } from '#services/project_places'
import {
  copyProject,
  createProject,
  deleteProject,
  findProject,
  reopenProject,
  updateProject,
  type ProjectData,
} from '#services/project_service'
import { projectValidator } from '#validators/project'

/** The projects of a company. Who is offered a place: ProjectPeopleController. */
export default class ProjectsController {
  async index({ inertia, request, company }: HttpContext) {
    const result = await Project.query()
      .where('company_id', company.id)
      // Those that take people first, the next to start at the top.
      .orderByRaw(
        '(closed_at is null and (ends_on is null or ends_on >= current_date)) desc, starts_on, id'
      )
      .paginate(parsePage(request.input('page')), 50)
    return inertia.render('employer/projects/index', {
      projects: await serializeProjects(result.all()),
      meta: { currentPage: result.currentPage, lastPage: result.lastPage },
    })
  }

  async create({ inertia, company }: HttpContext) {
    return inertia.render('employer/projects/form', {
      project: null,
      isHouse: company.isHouse,
      adverts: await advertsOf(company),
    })
  }

  async store(ctx: HttpContext) {
    const { response, company, auth, session } = ctx
    const data = await readForm(ctx)
    if (!data) return response.redirect().toPath('/employer/projects/new')
    const project = await createProject(company, auth.user!, data)
    await record(ctx, 'project.create', project)
    session.flash('success', 'Project saved. Nobody was asked yet: choose people to offer places.')
    return response.redirect().toPath(`/employer/projects/${project.id}`)
  }

  async show({ inertia, params, company, auth }: HttpContext) {
    const project = await findProject(company.id, params.id)
    return inertia.render('employer/projects/show', {
      ...(await serializeProject(project)),
      workCheck: await workCheckCard(project, auth.user!),
    })
  }

  async edit({ inertia, params, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    return inertia.render('employer/projects/form', {
      project: {
        id: project.id,
        title: project.title,
        description: project.description,
        client: project.client,
        places: project.places,
        ...project.period,
        skills: project.skills,
        adverts: project.adverts.map((job) => job.id),
      },
      isHouse: company.isHouse,
      adverts: await advertsOf(company),
    })
  }

  async update(ctx: HttpContext) {
    const { params, response, company, session } = ctx
    const project = await findProject(company.id, params.id)
    const back = `/employer/projects/${project.id}/edit`
    const data = await readForm(ctx)
    if (!data) return response.redirect().toPath(back)
    let told: number
    try {
      const saved = await updateProject(company, project.id, data)
      told = saved.told
    } catch (error) {
      if (!(error instanceof ProjectRefused)) throw error
      session.flashErrors({ [error.field ?? 'title']: error.message })
      return response.redirect().toPath(back)
    }
    await record(ctx, 'project.update', project, { title: data.title, places: data.places })
    session.flash(
      'success',
      told
        ? `Project saved. ${told === 1 ? 'One person gets' : `${told} people get`} an email about the new dates.`
        : 'Project saved.'
    )
    return response.redirect().toPath(`/employer/projects/${project.id}`)
  }

  async copy(ctx: HttpContext) {
    const { params, response, company, auth, session } = ctx
    const original = await findProject(company.id, params.id)
    const copy = await copyProject(original, auth.user!)
    await record(ctx, 'project.copy', copy, { title: copy.title, from: original.id })
    session.flash('success', 'A copy is saved, without the people. Check the title and the dates.')
    return response.redirect().toPath(`/employer/projects/${copy.id}/edit`)
  }

  async close(ctx: HttpContext) {
    const { params, response, company, auth, session } = ctx
    const project = await findProject(company.id, params.id)
    await closeProject(project, auth.user!)
    await record(ctx, 'project.close', project)
    session.flash('success', 'The project is closed. Whoever has a place keeps it.')
    return response.redirect().toPath(`/employer/projects/${project.id}`)
  }

  async reopen(ctx: HttpContext) {
    const { params, response, company, session } = ctx
    const project = await findProject(company.id, params.id)
    await reopenProject(project)
    await record(ctx, 'project.reopen', project)
    session.flash('success', 'The project is open again. The waiting list starts empty.')
    return response.redirect().toPath(`/employer/projects/${project.id}`)
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, session } = ctx
    const project = await findProject(company.id, params.id)
    try {
      await deleteProject(project.id)
    } catch (error) {
      if (!(error instanceof ProjectRefused)) throw error
      session.flash('error', error.message)
      return response.redirect().toPath(`/employer/projects/${project.id}`)
    }
    await record(ctx, 'project.delete', project)
    session.flash('success', 'Project deleted.')
    return response.redirect().toPath('/employer/projects')
  }
}

function record(
  ctx: HttpContext,
  action: `project.${'create' | 'update' | 'copy' | 'close' | 'reopen' | 'delete'}`,
  project: Project,
  meta: Record<string, unknown> = { title: project.title }
) {
  return audit(ctx, action, {
    companyId: ctx.company.id,
    subject: { type: 'project', id: project.id },
    meta,
  })
}

async function advertsOf(company: Company) {
  const jobs = await Job.query()
    .where('company_id', company.id)
    .select('id', 'title', 'status')
    .orderBy('id', 'desc')
  return jobs.map(({ id, title, status }) => ({ id, title, status }))
}

/**
 * The form, or null after putting what is wrong with it into the session.
 * Checked by hand: the default puts the whole form there, which is a cookie
 * and too small for a description. The page keeps what was typed.
 */
async function readForm({ request, session }: HttpContext): Promise<ProjectData | null> {
  const [error, data] = await projectValidator.tryValidate(request.all())
  if (error) {
    const messages = error.messages as Array<{ field: string; message: string }>
    session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
    return null
  }
  const { tags = [], requirements = [], adverts = [], endsOn = null, ...rest } = data
  const problems = projectProblems({ startsOn: data.startsOn, endsOn, tags }, new Date())
  if (Object.keys(problems).length) {
    session.flashErrors(problems)
    return null
  }
  return { ...rest, endsOn, adverts, skills: projectSkills(tags, requirements) }
}
