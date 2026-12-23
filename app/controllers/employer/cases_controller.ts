import type { HttpContext } from '@adonisjs/core/http'
import WrittenCase from '#models/written_case'
import { caseForTeam } from '#presenters/case_presenter'
import { audit } from '#services/audit'
import { addDocument, removeDocument, storePdf } from '#services/case_files'
import { suggestForTrial, suggestionModelBlock } from '#services/case_reading'
import { CaseRefused, answerWay, invite } from '#services/case_service'
import { LlmError } from '#services/llm/index'
import { findAdvert, findApplication } from '#services/team_scope'
import { renderMarkdown } from '#domain/markdown'
import {
  CASE_ANSWER_MAX,
  CASE_TEXT_MAX,
  DEFAULT_CASE,
  DOCUMENT_TEXT_MAX,
  cleanText,
} from '#domain/written_case'
import {
  caseTrialValidator,
  fileDocumentValidator,
  textDocumentValidator,
  wayAnswerValidator,
  writtenCaseValidator,
} from '#validators/written_case'

/**
 * The case of an advert with its documents, a trial of it, sending it to an
 * applicant and answering one who would rather do something else. Reading what
 * came back is in case_reading_controller.ts.
 */
export default class CasesController {
  async edit({ inertia, params, company, membership }: HttpContext) {
    const job = await findAdvert({ company, membership }, params.id)
    const current = await WrittenCase.findBy('jobId', job.id)
    return inertia.render('employer/jobs/case', {
      job: { id: job.id, title: job.title },
      saved: current !== null,
      modelAvailable: (await suggestionModelBlock(company.id)) !== 'unavailable',
      writtenCase: current
        ? await caseForTeam(current)
        : { ...DEFAULT_CASE, enabled: false, suggestsScores: false, documents: [] },
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, params, company, session } = ctx
    const job = await findAdvert(ctx, params.id)
    const page = `/employer/jobs/${job.id}/case`
    // Checked by hand: the default puts the whole form into the session,
    // which is a cookie and too small for it. The page keeps what was typed.
    const [error, data] = await writtenCaseValidator.tryValidate(request.all())
    if (error) {
      flashErrors(session, error)
      return response.redirect().toPath(page)
    }
    const current = await WrittenCase.updateOrCreate(
      { jobId: job.id },
      {
        enabled: data.enabled ?? false,
        title: cleanText(data.title, CASE_TEXT_MAX),
        text: cleanText(data.text, CASE_TEXT_MAX),
        minutes: data.minutes,
        points: data.points.map(({ title, lookFor }) => ({
          title: cleanText(title, CASE_TEXT_MAX),
          lookFor: lookFor ? cleanText(lookFor, CASE_TEXT_MAX) : null,
        })),
        suggestsScores: data.suggestsScores ?? false,
      }
    )
    await audit(ctx, 'case.update', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, enabled: current.enabled, suggestions: current.suggestsScores },
    })
    session.flash(
      'success',
      current.enabled
        ? 'Case saved. Whoever has started keeps the one they started with.'
        : 'Case saved. It is switched off, so it cannot be sent to anyone.'
    )
    return response.redirect().toPath(page)
  }

  async addDocument(ctx: HttpContext) {
    const { request, params, session } = ctx
    const job = await findAdvert(ctx, params.id)
    return this.#refusable(ctx, `/employer/jobs/${job.id}/case`, async () => {
      if (request.input('kind') === 'text') {
        const [error, data] = await textDocumentValidator.tryValidate(request.all())
        if (error) {
          flashErrors(session, error)
          return
        }
        await addDocument(job.id, data.title, { body: cleanText(data.body, DOCUMENT_TEXT_MAX) })
      } else {
        const { title, file } = await request.validateUsing(fileDocumentValidator)
        const stored = await storePdf(file, 'document').catch((error) => {
          if (!(error instanceof CaseRefused)) throw error
          return error.message
        })
        if (typeof stored === 'string') {
          session.flashErrors({ file: stored })
          return
        }
        await addDocument(job.id, title, stored)
      }
      await this.#noteDocuments(ctx, job)
      session.flash('success', 'Document added. Whoever has started goes on without it.')
    })
  }

  async removeDocument(ctx: HttpContext) {
    const { params, response, session } = ctx
    const job = await findAdvert(ctx, params.id)
    if (await removeDocument(job.id, Number(params.document))) {
      await this.#noteDocuments(ctx, job)
      session.flash('success', 'Document removed. Whoever has started still has it.')
    }
    return response.redirect().toPath(`/employer/jobs/${job.id}/case`)
  }

  #noteDocuments(ctx: HttpContext, job: { id: number; title: string }) {
    return audit(ctx, 'case.documents', {
      companyId: ctx.company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title },
    })
  }

  /** The case as a candidate sees it, and the list for the reader. */
  async trial({ inertia, params, company, membership, response, session }: HttpContext) {
    const job = await findAdvert({ company, membership }, params.id)
    const current = await WrittenCase.findBy('jobId', job.id)
    if (!current) {
      session.flash('error', 'Save the case first.')
      return response.redirect().toPath(`/employer/jobs/${job.id}/case`)
    }
    const { title, minutes, points, documents, suggestsScores } = await caseForTeam(current)
    return inertia.render('employer/jobs/case_trial', {
      job: { id: job.id, title: job.title },
      task: { title, minutes, points, documents, html: renderMarkdown(current.text) },
      canSuggest: suggestsScores && (await suggestionModelBlock(company.id)) === null,
    })
  }

  /** What a model would suggest for one point. Nothing of it is stored. */
  async trialPoint({ request, params, company, membership, response }: HttpContext) {
    const job = await findAdvert({ company, membership }, params.id)
    const current = await WrittenCase.findByOrFail('jobId', job.id)
    const { text, point } = await request.validateUsing(caseTrialValidator)
    if (!current.suggestsScores) {
      return response.status(409).send({ error: 'Suggestions are switched off for this case.' })
    }
    try {
      const answer = cleanText(text, CASE_ANSWER_MAX)
      const suggestion = await suggestForTrial(current, company.id, answer, point)
      if (!suggestion) return response.status(404).send({ error: 'This point is gone.' })
      return { suggestion }
    } catch (error) {
      if (!(error instanceof LlmError)) throw error
      return response.status(503).send({ error: error.message })
    }
  }

  async invite(ctx: HttpContext) {
    const { params, company, auth, session } = ctx
    const application = await findApplication(ctx, params.id)
    return this.#refusable(ctx, `/employer/applications/${application.id}`, async () => {
      const { again } = await invite(application, auth.user!)
      await audit(ctx, again ? 'case.invite_again' : 'case.invite', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId },
      })
      session.flash('success', `${application.candidateName} gets the case by email.`)
    })
  }

  /** To an applicant who would rather show their work in another way. */
  async answerWay(ctx: HttpContext) {
    const { params, request, company, session } = ctx
    const application = await findApplication(ctx, params.id)
    const { answer } = await request.validateUsing(wayAnswerValidator)
    return this.#refusable(ctx, `/employer/applications/${application.id}`, async () => {
      await answerWay(application, answer)
      await audit(ctx, 'case.way_answer', {
        companyId: company.id,
        subject: { type: 'application', id: application.id },
        meta: { job: application.jobId, answer },
      })
      session.flash('success', `${application.candidateName} gets an email with your answer.`)
    })
  }

  async #refusable(ctx: HttpContext, page: string, action: () => Promise<unknown>) {
    try {
      await action()
    } catch (error) {
      if (!(error instanceof CaseRefused)) throw error
      ctx.session.flash('error', error.message)
    }
    return ctx.response.redirect().toPath(page)
  }
}

function flashErrors(session: HttpContext['session'], error: { messages: unknown }) {
  const messages = error.messages as Array<{ field: string; message: string }>
  session.flashErrors(Object.fromEntries(messages.map((m) => [m.field, m.message])))
}
