import type { HttpContext } from '@adonisjs/core/http'
import { audit } from '#services/audit'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import Tag from '#models/tag'
import ScreeningQuestion from '#models/screening_question'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { jobValidator } from '#validators/job'
import { renderMarkdown } from '#domain/markdown'
import { slugify } from '#domain/slug'
import { canDo, type JobAction } from '#domain/job_lifecycle'
import { copiedTags, tagsWithRequirements } from '#services/match_service'
import { serializeForForm, serializeForList } from '#presenters/employer_job_presenter'
import { identityProvider } from '#services/identity/registry'
import { copyGuide } from '#services/interview_service'
import { copyKit } from '#services/interview_form_service'
import { advertChanged } from '#services/meaning/tracking'
import { cleanClient } from '#domain/house'
import { caseFilesOfAdvert, copyCase } from '#services/case_files'
import { copyExercise } from '#services/exercise_service'
import { codeRunner } from '#services/code_runner/registry'
import { deleteFiles } from '#services/recording_service'
import { copyVideoQuestions } from '#services/video_answer_service'
import { ADVERT_DAYS, JOB_STATUSES, type JobStatus } from '#domain/job_options'
import { gapsInAdvert, gapsMessage, newGaps, type AdvertText } from '#domain/advert_gaps'
import { llmAvailable } from '#services/llm/index'
import { allowance } from '#services/billing/allowance'
import { managersOf } from '#services/team_service'
import { advertsOf, findAdvert, onlyAdverts } from '#services/team_scope'

export default class JobsController {
  async index({ inertia, company, membership, request }: HttpContext) {
    const team = { company, membership }
    const status = request.input('status') as JobStatus | undefined
    const query = advertsOf(team)
      .select('jobs.*')
      .select(
        db.raw('(select count(*) from applications a where a.job_id = jobs.id) as applicants'),
        db.raw(
          "(select count(*) from applications a where a.job_id = jobs.id and a.status = 'new') as new_applicants"
        )
      )
      .orderBy('updated_at', 'desc')
    if (status && JOB_STATUSES.includes(status)) {
      query.where('status', status)
    }
    const jobs = await query

    const counts = await onlyAdverts(db.from('jobs').where('company_id', company.id), team)
      .groupBy('status')
      .select('status')
      .count('* as total')

    return inertia.render('employer/jobs/index', {
      jobs: jobs.map(serializeForList),
      status: status ?? null,
      counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.total)])),
    })
  }

  async create(ctx: HttpContext) {
    return ctx.inertia.render('employer/jobs/form', {
      job: null,
      identityChecks: identityProvider() !== null,
      canDraft: await this.canDraft(ctx),
      isHouse: ctx.company.isHouse,
    })
  }

  async store(ctx: HttpContext) {
    const { request, response, company, auth, session } = ctx
    const data = await request.validateUsing(jobValidator)
    if (
      data.salaryMin !== undefined &&
      data.salaryMax !== undefined &&
      data.salaryMin > data.salaryMax
    ) {
      session.flashErrors({ salaryMax: 'The upper bound must not be below the lower bound.' })
      return response.redirect().back()
    }

    const job = await db.transaction(async (trx) => {
      const created = await Job.create(
        {
          ...this.attributes(data, company),
          companyId: company.id,
          createdById: auth.user!.id,
          status: 'draft',
        },
        { client: trx }
      )
      const tags = await Tag.findOrCreateMany(data.tags ?? [], trx, { forAdvert: true })
      await created.related('tags').sync(tagsWithRequirements(tags, data.requirements))
      created.tagsText = tags.map((tag) => tag.name).join(' ')
      await created.save()
      await this.saveQuestions(created, data.questions ?? [], trx)
      return created
    })

    await audit(ctx, 'job.create', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title },
    })
    session.flash('success', 'Draft saved. Publish it when it is ready.')
    return response.redirect(`/employer/jobs/${job.id}/edit`)
  }

  async edit(ctx: HttpContext) {
    const { inertia, params, company } = ctx
    const job = await findAdvert(ctx, params.id)
    await job.load('tags')
    await job.load('questions')
    return inertia.render('employer/jobs/form', {
      job: serializeForForm(job),
      identityChecks: identityProvider() !== null,
      canDraft: await this.canDraft(ctx),
      isHouse: ctx.company.isHouse,
      interviewsAvailable: await llmAvailable('interview', { companyId: company.id }),
      exercisesAvailable: codeRunner() !== null,
      managers: ctx.membership.may('adverts.assign') ? await managersOf(company.id, job.id) : [],
    })
  }

  async update(ctx: HttpContext) {
    const { request, response, params, company, session } = ctx
    const job = await findAdvert(ctx, params.id)
    const data = await request.validateUsing(jobValidator)
    if (
      data.salaryMin !== undefined &&
      data.salaryMax !== undefined &&
      data.salaryMin > data.salaryMax
    ) {
      session.flashErrors({ salaryMax: 'The upper bound must not be below the lower bound.' })
      return response.redirect().back()
    }

    const gaps = await db.transaction(async (trx) => {
      // Everyone can read an advert that is not a draft, a closed one too. Gaps
      // it already had may stay, so that old adverts can still be edited.
      const before = await this.lockedText(job.id, trx)
      const added = before.status === 'draft' ? [] : newGaps(before, data)
      if (added.length > 0) return added
      job.useTransaction(trx)
      const tags = await Tag.findOrCreateMany(data.tags ?? [], trx, { forAdvert: true })
      job.merge({
        ...this.attributes(data, company),
        tagsText: tags.map((tag) => tag.name).join(' '),
      })
      await job.save()
      await job.related('tags').sync(tagsWithRequirements(tags, data.requirements))
      await this.saveQuestions(job, data.questions ?? [], trx)
      await advertChanged(job.id, trx)
      return []
    })
    if (gaps.length > 0) {
      session.flash('error', `Not saved: people can already read this advert. ${gapsMessage(gaps)}`)
      return response.redirect().back()
    }

    await audit(ctx, 'job.update', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title },
    })
    session.flash('success', 'Advert saved.')
    return response.redirect().back()
  }

  async transition(ctx: HttpContext) {
    const { params, response, company, session, auth } = ctx
    const job = await findAdvert(ctx, params.id)
    const action = params.action as JobAction

    if (!['publish', 'close', 'reopen'].includes(action) || !canDo(action, job.status)) {
      session.flash('error', `A ${job.status} advert cannot be changed that way.`)
      return response.redirect().back()
    }

    if (action !== 'close' && company.isSuspended) {
      session.flash('error', 'Your company is suspended, so nothing can be published.')
      return response.redirect().back()
    }

    if (action !== 'close' && job.hiddenAt) {
      session.flash('error', 'A moderator hid this advert. It cannot be put back up.')
      return response.redirect().back()
    }

    if (action !== 'close' && !auth.user!.isVerified) {
      session.flash('error', 'Confirm your email address before publishing.')
      return response.redirect().back()
    }

    const now = DateTime.now()
    if (action === 'publish' || action === 'reopen') {
      job.status = 'published'
      job.publishedAt = now
      job.firstPublishedAt ??= now
      job.expiresAt = now.plus({ days: job.advertDays })
      job.closedAt = null
      job.reminderSentAt = null
    } else {
      job.status = 'closed'
      job.closedAt = now
    }

    const refusal = await db.transaction(async (trx) => {
      if (action !== 'close') {
        const { why } = await allowance(company.id, 'open_adverts', { trx, exceptJob: job.id })
        if (why) return why
        // Locked and read again: what is checked is what gets published.
        const found = gapsInAdvert(await this.lockedText(job.id, trx))
        if (found.length > 0) return gapsMessage(found)
      }
      await job.useTransaction(trx).save()
      await advertChanged(job.id, trx)
      return null
    })
    if (refusal) {
      session.flash('error', refusal)
      return response.redirect().back()
    }

    await audit(ctx, `job.${action}`, {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title },
    })
    session.flash(
      'success',
      action === 'close'
        ? 'Advert closed. It no longer shows in search and takes no new applications.'
        : `Published. The advert runs until ${job.expiresAt!.toFormat('d LLL yyyy')}.`
    )
    return response.redirect().back()
  }

  /**
   * Renders Markdown the way the public page will, for the preview tab of
   * the advert form. Nothing is stored.
   */
  async preview({ request }: HttpContext) {
    const source = String(request.input('description', '')).slice(0, 20_000)
    return { html: renderMarkdown(source) }
  }

  /**
   * A new draft with the same text, settings, tags and questions. Handy for
   * the same role in another city.
   */
  async duplicate(ctx: HttpContext) {
    const { params, response, company, auth, session } = ctx
    const original = await findAdvert(ctx, params.id)
    await original.load('tags')
    await original.load('questions')

    const copy = await db.transaction(async (trx) => {
      const created = await Job.create(
        {
          companyId: company.id,
          createdById: auth.user!.id,
          title: original.title,
          slug: original.slug,
          description: original.description,
          descriptionHtml: original.descriptionHtml,
          location: original.location,
          remotePolicy: original.remotePolicy,
          employmentType: original.employmentType,
          seniority: original.seniority,
          salaryMin: original.salaryMin,
          salaryMax: original.salaryMax,
          salaryCurrency: original.salaryCurrency,
          salaryPeriod: original.salaryPeriod,
          tagsText: original.tagsText,
          advertDays: original.advertDays,
          asksIdentity: original.asksIdentity,
          client: original.client,
          status: 'draft',
        },
        { client: trx }
      )
      await created.related('tags').sync(copiedTags(original))
      for (const question of original.questions) {
        await ScreeningQuestion.create(
          {
            jobId: created.id,
            position: question.position,
            prompt: question.prompt,
            kind: question.kind,
            required: question.required,
          },
          { client: trx }
        )
      }
      await copyGuide(original.id, created.id, trx)
      await copyKit(original.id, created.id, trx)
      await copyExercise(original.id, created.id, trx)
      await copyCase(original.id, created.id, trx)
      await copyVideoQuestions(original.id, created.id, trx)
      return created
    })

    await audit(ctx, 'job.duplicate', {
      companyId: company.id,
      subject: { type: 'job', id: copy.id },
      meta: { from: original.id, title: original.title },
    })
    session.flash('success', 'A copy was saved as a draft.')
    return response.redirect(`/employer/jobs/${copy.id}/edit`)
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, session } = ctx
    const job = await findAdvert(ctx, params.id)
    if (!canDo('delete', job.status)) {
      session.flash('error', 'Only drafts can be deleted. Close the advert instead.')
      return response.redirect().back()
    }
    const files = await caseFilesOfAdvert(job.id)
    await job.delete()
    await deleteFiles(files)
    await audit(ctx, 'job.delete', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title },
    })
    session.flash('success', 'Draft deleted.')
    return response.redirect('/employer/jobs')
  }

  /**
   * Replaces the questions with the submitted list. Questions keep their id
   * when they come back with it, so answers already given stay attached.
   * Removing a question removes its answers too.
   */
  private async saveQuestions(
    job: Job,
    questions: Array<{ id?: number; prompt: string; kind: 'text' | 'yes_no'; required: boolean }>,
    trx: TransactionClientContract
  ) {
    const existing = await ScreeningQuestion.query({ client: trx }).where('job_id', job.id)
    const byId = new Map(existing.map((q) => [q.id, q]))
    const kept = new Set<number>()

    for (const [position, item] of questions.entries()) {
      const current = item.id ? byId.get(item.id) : undefined
      if (current) {
        current.useTransaction(trx)
        current.merge({ prompt: item.prompt, kind: item.kind, required: item.required, position })
        await current.save()
        kept.add(current.id)
      } else {
        await ScreeningQuestion.create(
          {
            jobId: job.id,
            prompt: item.prompt,
            kind: item.kind,
            required: item.required,
            position,
          },
          { client: trx }
        )
      }
    }

    const removed = existing.filter((q) => !kept.has(q.id)).map((q) => q.id)
    if (removed.length) {
      await ScreeningQuestion.query({ client: trx }).whereIn('id', removed).delete()
    }
  }

  /**
   * What everyone reads of an advert, as it is saved now. The row stays
   * locked, so an edit and a publication cannot pass each other.
   */
  private async lockedText(
    id: number,
    trx: TransactionClientContract
  ): Promise<AdvertText & { status: JobStatus }> {
    const job = await Job.query({ client: trx }).where('id', id).forUpdate().firstOrFail()
    await job.load('tags')
    await job.load('questions')
    const { title, description, location, client, status, questions } = job
    const tags = job.tags.map((t) => t.name)
    return { title, description, location, client, status, questions, tags }
  }

  /** Whether the form offers drafts and checks by a language model. */
  private async canDraft({ auth, company }: HttpContext) {
    if (!auth.user!.isVerified || company.isSuspended) return false
    return llmAvailable('drafting', { companyId: company.id })
  }

  private attributes(
    data: Awaited<ReturnType<typeof jobValidator.validate>>,
    company: HttpContext['company']
  ) {
    const hasSalary = data.salaryMin !== undefined || data.salaryMax !== undefined
    return {
      title: data.title,
      slug: slugify(data.title),
      description: data.description,
      descriptionHtml: renderMarkdown(data.description),
      location: data.location ?? null,
      remotePolicy: data.remotePolicy,
      employmentType: data.employmentType,
      seniority: data.seniority,
      salaryMin: data.salaryMin ?? null,
      salaryMax: data.salaryMax ?? null,
      salaryCurrency: hasSalary ? (data.salaryCurrency ?? null) : null,
      salaryPeriod: hasSalary ? (data.salaryPeriod ?? 'year') : null,
      advertDays: data.advertDays ?? ADVERT_DAYS.default,
      client: company.isHouse ? cleanClient(data.client) : null,
      // The form leaves it out while identity checks are off; the choice
      // stays for when they are back.
      ...(data.asksIdentity === undefined ? {} : { asksIdentity: data.asksIdentity }),
    }
  }
}
