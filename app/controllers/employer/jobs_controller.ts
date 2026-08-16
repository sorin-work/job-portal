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
import { actionsFor, canDo, type JobAction } from '#domain/job_lifecycle'
import { ADVERT_DAYS, JOB_STATUSES, type JobStatus } from '#domain/job_options'

function serializeForList(job: Job) {
  return {
    applicants: Number(job.$extras.applicants ?? 0),
    newApplicants: Number(job.$extras.new_applicants ?? 0),
    id: job.id,
    title: job.title,
    status: job.status,
    location: job.location,
    remotePolicy: job.remotePolicy,
    publishedAt: job.publishedAt?.toISO() ?? null,
    expiresAt: job.expiresAt?.toISO() ?? null,
    updatedAt: (job.updatedAt ?? job.createdAt).toISO(),
    path: job.path,
    hidden: job.hiddenAt !== null,
    actions: actionsFor(job.status),
  }
}

function serializeForForm(job: Job) {
  return {
    id: job.id,
    status: job.status,
    title: job.title,
    description: job.description,
    location: job.location ?? '',
    remotePolicy: job.remotePolicy,
    employmentType: job.employmentType,
    seniority: job.seniority,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    salaryCurrency: job.salaryCurrency ?? '',
    salaryPeriod: job.salaryPeriod ?? 'year',
    advertDays: job.advertDays,
    tags: job.tags.map((tag) => tag.name),
    questions: job.questions.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      kind: q.kind,
      required: q.required,
    })),
    path: job.path,
    actions: actionsFor(job.status),
  }
}

export default class JobsController {
  async index({ inertia, company, request }: HttpContext) {
    const status = request.input('status') as JobStatus | undefined
    const query = Job.query()
      .where('company_id', company.id)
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

    const counts = await db
      .from('jobs')
      .where('company_id', company.id)
      .groupBy('status')
      .select('status')
      .count('* as total')

    return inertia.render('employer/jobs/index', {
      jobs: jobs.map(serializeForList),
      status: status ?? null,
      counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.total)])),
    })
  }

  async create({ inertia }: HttpContext) {
    return inertia.render('employer/jobs/form', { job: null })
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
          ...this.attributes(data),
          companyId: company.id,
          createdById: auth.user!.id,
          status: 'draft',
        },
        { client: trx }
      )
      const tags = await Tag.findOrCreateMany(data.tags ?? [], trx)
      await created.related('tags').sync(tags.map((tag) => tag.id))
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

  async edit({ inertia, params, company }: HttpContext) {
    const job = await this.findJob(company.id, params.id)
    await job.load('tags')
    await job.load('questions')
    return inertia.render('employer/jobs/form', { job: serializeForForm(job) })
  }

  async update(ctx: HttpContext) {
    const { request, response, params, company, session } = ctx
    const job = await this.findJob(company.id, params.id)
    const data = await request.validateUsing(jobValidator)
    if (
      data.salaryMin !== undefined &&
      data.salaryMax !== undefined &&
      data.salaryMin > data.salaryMax
    ) {
      session.flashErrors({ salaryMax: 'The upper bound must not be below the lower bound.' })
      return response.redirect().back()
    }

    await db.transaction(async (trx) => {
      job.useTransaction(trx)
      const tags = await Tag.findOrCreateMany(data.tags ?? [], trx)
      job.merge({ ...this.attributes(data), tagsText: tags.map((tag) => tag.name).join(' ') })
      await job.save()
      await job.related('tags').sync(tags.map((tag) => tag.id))
      await this.saveQuestions(job, data.questions ?? [], trx)
    })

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
    const job = await this.findJob(company.id, params.id)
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
      job.expiresAt = now.plus({ days: job.advertDays })
      job.closedAt = null
      job.reminderSentAt = null
      session.flash(
        'success',
        `Published. The advert runs until ${job.expiresAt.toFormat('d LLL yyyy')}.`
      )
    } else {
      job.status = 'closed'
      job.closedAt = now
      session.flash(
        'success',
        'Advert closed. It no longer shows in search and takes no new applications.'
      )
    }
    await audit(ctx, `job.${action}`, {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title },
    })
    await job.save()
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
    const original = await this.findJob(company.id, params.id)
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
          status: 'draft',
        },
        { client: trx }
      )
      await created.related('tags').sync(original.tags.map((tag) => tag.id))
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
    const job = await this.findJob(company.id, params.id)
    if (!canDo('delete', job.status)) {
      session.flash('error', 'Only drafts can be deleted. Close the advert instead.')
      return response.redirect().back()
    }
    await job.delete()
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
   * Every lookup goes through the company, so an id from another company is
   * a 404, not a 403 that would confirm the advert exists.
   */
  private async findJob(companyId: number, id: unknown) {
    return Job.query()
      .where('company_id', companyId)
      .where('id', Number(id) || 0)
      .firstOrFail()
  }

  private attributes(data: Awaited<ReturnType<typeof jobValidator.validate>>) {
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
    }
  }
}
