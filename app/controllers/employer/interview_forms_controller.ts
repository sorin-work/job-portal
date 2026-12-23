import type { HttpContext } from '@adonisjs/core/http'
import type Application from '#models/application'
import type { AuditAction } from '#domain/audit'
import { slugify } from '#domain/slug'
import { findApplication } from '#controllers/employer/applicants_controller'
import {
  draftOf,
  formPage,
  formsAsCsv,
  formsSideBySide,
} from '#presenters/interview_form_presenter'
import { audit } from '#services/audit'
import {
  DraftChanged,
  FormRefused,
  beginForm,
  correctForm,
  dropDraft,
  readForms,
  readWithoutForm,
  saveDraft,
  sendForm,
  writeAfterAll,
  type DraftSave,
} from '#services/interview_form_service'
import { formCorrectionValidator, interviewFormValidator } from '#validators/interview_kit'

/**
 * The forms about conversations with an applicant: the viewer's own, and all
 * of them side by side for those who may read them. Saving and sending are
 * JSON, so that the page keeps what is being typed whatever happens.
 */
export default class InterviewFormsController {
  async show(ctx: HttpContext) {
    const application = await this.#find(ctx)
    this.#keepOut(ctx)
    return ctx.inertia.render(
      'employer/applicants/form',
      await formPage(application, ctx.auth.user!)
    )
  }

  async begin(ctx: HttpContext) {
    const application = await this.#find(ctx)
    await this.#refusable(ctx, () => beginForm(application.id, ctx.auth.user!))
    return ctx.response.redirect().toPath(formPath(application))
  }

  async save(ctx: HttpContext) {
    const application = await this.#find(ctx)
    return this.#json(ctx, async (save) => {
      await saveDraft(application.id, ctx.auth.user!, save)
      return { saved: save.version }
    })
  }

  async send(ctx: HttpContext) {
    const application = await this.#find(ctx)
    return this.#json(ctx, async (save) => {
      const sent = await sendForm(application.id, ctx.auth.user!, save)
      // Not which way it went: everybody in the company can read the log.
      if (sent) await this.#log(ctx, 'interview.form_send', application)
      return { sent: true }
    })
  }

  async destroy(ctx: HttpContext) {
    const application = await this.#find(ctx)
    const dropped = await this.#refusable(ctx, () => dropDraft(application.id, ctx.auth.user!))
    if (dropped) ctx.session.flash('success', 'Your draft is deleted.')
    return ctx.response.redirect().toPath(formPath(application))
  }

  /**
   * Not in the log: that a colleague changed their mind is more than somebody
   * who has yet to write a form may learn. The form shows it with its date.
   */
  async correct(ctx: HttpContext) {
    const application = await this.#find(ctx)
    const correction = await ctx.request.validateUsing(formCorrectionValidator)
    const done = await this.#refusable(ctx, () =>
      correctForm(application.id, ctx.auth.user!, {
        ...correction,
        topic: correction.topic ?? null,
      })
    )
    if (done) ctx.session.flash('success', 'Your correction stands next to what you sent.')
    return ctx.response.redirect().toPath(formPath(application))
  }

  async index(ctx: HttpContext) {
    const application = await this.#find(ctx)
    const forms = await readForms(application.id, ctx.auth.user!)
    if (!forms) return this.#notYet(ctx, application)
    this.#keepOut(ctx)
    return ctx.inertia.render(
      'employer/applicants/forms',
      await formsSideBySide(application, forms, ctx.auth.user!)
    )
  }

  /** What was sent about one applicant, for those who may read it here as well. */
  async export(ctx: HttpContext) {
    const { response } = ctx
    const application = await this.#find(ctx)
    const forms = await readForms(application.id, ctx.auth.user!)
    if (!forms) return this.#notYet(ctx, application)
    await this.#log(ctx, 'interview.form_export', application)
    this.#keepOut(ctx)
    response.header('content-type', 'text/csv; charset=utf-8')
    response.header(
      'content-disposition',
      `attachment; filename="forms-${slugify(application.candidateName)}.csv"`
    )
    return formsAsCsv(application, forms)
  }

  async read(ctx: HttpContext) {
    const application = await this.#find(ctx)
    const done = await this.#refusable(ctx, () => readWithoutForm(application.id, ctx.auth.user!))
    if (!done) return ctx.response.redirect().toPath(formPath(application))
    await this.#log(ctx, 'interview.form_read', application)
    return ctx.response.redirect().toPath(`/employer/applications/${application.id}/forms`)
  }

  async writeAfterAll(ctx: HttpContext) {
    const application = await this.#find(ctx)
    const done = await this.#refusable(ctx, () => writeAfterAll(application.id, ctx.auth.user!))
    if (!done) {
      return ctx.response.redirect().toPath(`/employer/applications/${application.id}/forms`)
    }
    await this.#log(ctx, 'interview.form_read_undo', application)
    return ctx.response.redirect().toPath(formPath(application))
  }

  /** The one place where these routes find an applicant. */
  #find({ company, params }: HttpContext) {
    return findApplication(company.id, params.id)
  }

  /** Going back in the browser must not show an old draft, and no proxy keeps one. */
  #keepOut({ response }: HttpContext) {
    response.header('cache-control', 'private, no-store')
  }

  #notYet({ session, response }: HttpContext, application: Application) {
    session.flash('error', 'You can read the forms of the others once you have sent your own.')
    return response.redirect().toPath(formPath(application))
  }

  #log(ctx: HttpContext, action: AuditAction, application: Application) {
    return audit(ctx, action, {
      companyId: ctx.company.id,
      subject: { type: 'application', id: application.id },
      meta: { job: application.jobId },
    })
  }

  async #refusable(ctx: HttpContext, action: () => Promise<unknown>) {
    try {
      await action()
      return true
    } catch (error) {
      if (!(error instanceof FormRefused)) throw error
      ctx.session.flash('error', error.message)
      return false
    }
  }

  async #json(ctx: HttpContext, action: (save: DraftSave) => Promise<object>) {
    const { request, response } = ctx
    const [invalid, data] = await interviewFormValidator.tryValidate(request.all())
    if (invalid) {
      const [first] = invalid.messages as Array<{ message: string }>
      return response.status(422).send({ error: first.message })
    }
    const { content, ...stamp } = data
    try {
      return await action({
        ...stamp,
        content: {
          answers: content.answers.map(({ level, note }) => ({
            level: level ?? null,
            note: note ?? '',
          })),
          recommendation: content.recommendation ?? null,
          reason: content.reason ?? '',
        },
      })
    } catch (error) {
      if (!(error instanceof FormRefused)) throw error
      const stored = error instanceof DraftChanged ? draftOf(error.stored) : undefined
      return response.status(409).send({ error: error.message, stored })
    }
  }
}

const formPath = (application: Application) => `/employer/applications/${application.id}/form`
