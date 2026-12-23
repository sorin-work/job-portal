import type { HttpContext } from '@adonisjs/core/http'
import ProjectPerson from '#models/project_person'
import { toCsv } from '#domain/csv'
import { parsePage } from '#domain/paging'
import { FILE_HEADER, piecesFromCsv } from '#domain/work_file'
import {
  placesForFile,
  serializeOpenReview,
  serializePersonsWork,
  serializeSettings,
  serializeWorkCheck,
} from '#presenters/work_check_presenter'
import { audit } from '#services/audit'
import { findProject } from '#services/project_service'
import { WorkRefused, receivePieces, saveWorkCheck } from '#services/work_check_service'
import { findOpenReview } from '#services/work_review_service'
import { answerRefusals, problemsByField, readReview } from '#controllers/work_reviews_http'
import {
  filePiecesValidator,
  workFileValidator,
  workSettingsValidator,
} from '#validators/work_checks'
import type Project from '#models/project'

const PROBLEMS_SHOWN = 20

/** Checking the work of a project, for the people of the company. */
export default class WorkChecksController {
  async show({ inertia, params, company, auth }: HttpContext) {
    const project = await findProject(company.id, params.id)
    return inertia.render(
      'employer/projects/work/index',
      await serializeWorkCheck(project, auth.user!)
    )
  }

  async edit({ inertia, params, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    return inertia.render('employer/projects/work/settings', await serializeSettings(project))
  }

  async update(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const project = await findProject(company.id, params.id)
    const url = `/employer/projects/${project.id}/work`
    // By hand: the default puts the whole form into the session, which is a cookie.
    const [error, data] = await workSettingsValidator.tryValidate(request.all())
    if (error) {
      session.flashErrors(problemsByField(error.messages))
      return response.redirect().toPath(`${url}/settings`)
    }
    const criteria = data.criteria.map(({ name, text }) => ({ name, text: text ?? '' }))
    if (new Set(criteria.map((one) => JSON.stringify(one))).size < criteria.length) {
      session.flashErrors({ criteria: 'Two criteria are the same.' })
      return response.redirect().toPath(`${url}/settings`)
    }
    const { share, secondShare, people = [], colleagues = [] } = data
    await saveWorkCheck(project, { criteria, share, secondShare, people, colleagues })
    await record(ctx, 'project.work_settings', project, { criteria: criteria.length, share })
    session.flash('success', 'Saved. What was sent before keeps the criteria it was made with.')
    return response.redirect().toPath(url)
  }

  /** The people of the project with their numbers, to be filled in and sent back. */
  async template({ params, response, company }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const places = await placesForFile(project)
    const rows = places.map(({ id, name }) => [id, name, '', '', '', ''])
    response.header('content-type', 'text/csv; charset=utf-8')
    response.header('content-disposition', `attachment; filename="work-${project.id}.csv"`)
    // Without the mark at the start Excel reads names with accents wrong.
    return '\uFEFF' + toCsv(FILE_HEADER, rows)
  }

  /** Answers with JSON: what is wrong with a file can be a long list. */
  async upload(ctx: HttpContext) {
    const { params, request, response, company } = ctx
    const project = await findProject(company.id, params.id)
    const refuse = (error: string, problems: string[] = []) =>
      response.unprocessableEntity({ error, problems })
    if (company.isSuspended) return refuse('Your company is suspended.')

    const { csv } = await request.validateUsing(workFileValidator)
    const file = piecesFromCsv(csv)
    if ('problem' in file) return refuse(file.problem)
    /** Empty rows are skipped, so the number alone would not find it. */
    const which = (index: number) => {
      const { id } = file.pieces[index]
      return `Piece ${index + 1}${id ? ` (${id.slice(0, 40)})` : ''}`
    }
    const about = (field: string) => which(Number(field.split('.')[1]))
    const [error, data] = await filePiecesValidator.tryValidate(file)
    const problems: string[] = []
    if (error) {
      for (const { field, message } of error.messages as Problem[]) {
        // As the columns of the file are called, and not the fields of the API.
        const said = message.replace('place_id field', 'place').replace('url field', 'link')
        problems.push(`${about(field)}: ${said}.`)
      }
    } else {
      for (const [index, piece] of data.pieces.entries()) {
        if (!piece.place_id) problems.push(`${which(index)}: say whose work it is, in "place".`)
        if (!piece.text && !piece.url) {
          problems.push(`${which(index)}: it needs a text or a link, or both.`)
        }
      }
    }
    if (!data || problems.length) {
      const more = problems.length - PROBLEMS_SHOWN
      return refuse('Nothing was stored, because something in the file is not right.', [
        ...problems.slice(0, PROBLEMS_SHOWN),
        ...(more > 0 ? [`and ${more} more`] : []),
      ])
    }

    try {
      const received = await receivePieces(
        project.id,
        'file',
        data.pieces.map((piece) => ({
          id: piece.id,
          placeId: piece.place_id,
          title: piece.title,
          text: piece.text ?? null,
          url: piece.url ?? null,
        }))
      )
      const created = received.filter(({ result }) => result === 'created').length
      if (created) await record(ctx, 'project.work_file', project, { pieces: created })
      return { created, unchanged: received.length - created }
    } catch (refusal) {
      if (!(refusal instanceof WorkRefused)) throw refusal
      if (!refusal.field) return refuse(refusal.message)
      return refuse('Nothing was stored, because something in the file is not right.', [
        `${about(refusal.field)}: ${refusal.message}.`,
      ])
    }
  }

  async person({ inertia, params, request, company, auth }: HttpContext) {
    const project = await findProject(company.id, params.id)
    const person = await ProjectPerson.query()
      .where('project_id', project.id)
      .where('id', params.personId)
      .preload('application')
      .preload('contactRequest')
      .firstOrFail()
    return inertia.render(
      'employer/projects/work/person',
      await serializePersonsWork(project, person, auth.user!, parsePage(request.input('page')))
    )
  }

  async review(ctx: HttpContext) {
    const { inertia, params, company, auth, response, session } = ctx
    const project = await findProject(company.id, params.id)
    const url = `/employer/projects/${project.id}/work`
    const review = await findOpenReview(project, { userId: auth.user!.id }, params.reviewId)
    if (!review) {
      session.flash('error', 'This review is sent already, or it is not yours.')
      return response.redirect().toPath(url)
    }
    return inertia.render('employer/projects/work/review', {
      ...(await serializeOpenReview(project, review)),
      back: url,
    })
  }

  async send(ctx: HttpContext) {
    const { params, company, auth } = ctx
    const project = await findProject(company.id, params.id)
    const back = `/employer/projects/${project.id}/work`
    return answerRefusals(ctx, back, `${back}/reviews/${params.reviewId}`, async () => {
      await readReview(ctx, project, { userId: auth.user!.id }, Number(params.reviewId))
      await record(ctx, 'project.work_review', project)
    })
  }
}

type Problem = { field: string; message: string }

/** Never whose work: that would outlive a deleted account. */
function record(
  ctx: HttpContext,
  action: 'project.work_settings' | 'project.work_file' | 'project.work_review',
  project: Project,
  meta: Record<string, number> = {}
) {
  return audit(ctx, action, {
    companyId: ctx.company.id,
    subject: { type: 'project', id: project.id },
    meta: { title: project.title, ...meta },
  })
}
