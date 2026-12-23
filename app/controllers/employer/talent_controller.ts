import type { HttpContext } from '@adonisjs/core/http'
import ContactRequest from '#models/contact_request'
import InterviewGuide from '#models/interview_guide'
import { askProblem, contactStatus, isInvitation } from '#domain/contact_requests'
import { publicCandidate, talentCard } from '#domain/talent'
import { parseTalentSearch } from '#domain/talent_search'
import { audit } from '#services/audit'
import { countSearch } from '#services/billing/allowance'
import { ContactRefused, askToTalk, openAdverts } from '#services/contact_request_service'
import { llmAvailable } from '#services/llm/index'
import { skillSuggestions } from '#services/profile_service'
import { spaceInUse } from '#services/meaning/spaces'
import { loadTalentSources, searchTalent, visibleTo } from '#services/talent_service'
import { askValidator } from '#validators/talent'

/**
 * The talent pool as a company sees it. People are found by their public id
 * and only through visibleTo; somebody who switched off or hides from this
 * company is a 404 like an id that never was.
 */
export default class TalentController {
  async index({ inertia, request, company }: HttpContext) {
    const search = parseTalentSearch(request.qs())
    if (!(await openAdverts(company.id).first())) {
      return inertia.render('employer/talent/index', { allowed: false as const, search })
    }

    const refusal = await countSearch(company.id, search)
    if (refusal) {
      return inertia.render('employer/talent/index', {
        allowed: true as const,
        refusal,
        search,
        candidates: [],
        meta: { total: 0, currentPage: 1, lastPage: 1 },
        suggestions: await skillSuggestions(),
        meaning: 'off' as const,
        searchesByMeaning: (await spaceInUse()) !== null,
      })
    }

    const { result, meaning } = await searchTalent(company, search)
    const rows = result.all()
    const sources = await loadTalentSources(rows)
    const asked = await ContactRequest.query()
      .where('company_id', company.id)
      .whereIn(
        'candidate_id',
        rows.map((row) => row.userId)
      )
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
    const lastAsked = new Map(asked.map((other) => [other.candidateId, statusNow(other)]))

    const now = new Date()
    return inertia.render('employer/talent/index', {
      allowed: true as const,
      search,
      candidates: sources.map((source, index) => ({
        ...talentCard(source, now),
        asked: lastAsked.get(rows[index].userId) ?? null,
        ...(rows[index].$extras.by_meaning ? { byMeaning: true as const } : {}),
      })),
      meta: {
        total: result.total,
        currentPage: result.currentPage,
        lastPage: result.lastPage,
      },
      suggestions: await skillSuggestions(),
      meaning,
      searchesByMeaning: (await spaceInUse()) !== null,
    })
  }

  async show(ctx: HttpContext) {
    const { inertia, params, request, response, company } = ctx
    const adverts = await openAdverts(company.id)
    if (!adverts.length) return response.redirect('/employer/talent')

    const row = await visibleTo(company).where('public_id', params.id).firstOrFail()
    const [source] = await loadTalentSources([row])
    const earlier = await ContactRequest.query()
      .where('candidate_id', row.userId)
      .where('company_id', company.id)
    const now = new Date()
    const problemFor = (jobId: number | null) =>
      askProblem(
        earlier.map((other) => ({
          jobId: other.jobId,
          status: other.status,
          expiresAt: other.expiresAt.toJSDate(),
          answeredAt: other.answeredAt?.toJSDate() ?? null,
        })),
        jobId,
        now
      )

    // The id is the public one, so the log does not say who it was.
    await audit(ctx, 'talent.view', { companyId: company.id, meta: { profile: row.publicId } })

    const free = adverts.filter((job) => !problemFor(job.id))
    const guides = (await llmAvailable('interview', { companyId: company.id }))
      ? await InterviewGuide.query()
          .where('enabled', true)
          .whereIn(
            'job_id',
            free.map((job) => job.id)
          )
      : []
    const wanted = Number(request.input('job'))
    return inertia.render('employer/talent/show', {
      candidate: publicCandidate(source, now),
      problem: problemFor(null),
      adverts: free.map((job) => ({
        id: job.id,
        title: job.title,
        interview: guides.some((guide) => guide.jobId === job.id),
      })),
      // From the shortlist of this advert.
      invitingTo: free.find((job) => job.id === wanted)?.id ?? null,
    })
  }

  async ask(ctx: HttpContext) {
    const { request, params, response, company, auth, session } = ctx
    const data = await request.validateUsing(askValidator)
    let created: ContactRequest | null
    try {
      created = await askToTalk(company, auth.user!, params.id, data)
    } catch (error) {
      if (!(error instanceof ContactRefused)) throw error
      if (error.field) session.flashErrors({ [error.field]: error.message })
      else session.flash('error', error.message)
      return response.redirect().back()
    }
    if (!created) return response.notFound()

    const invitation = isInvitation(created.kind)
    await audit(ctx, invitation ? 'talent.invite' : 'talent.ask', {
      companyId: company.id,
      subject: { type: 'job', id: created.jobId },
      meta: { profile: params.id },
    })
    session.flash(
      'success',
      `Your ${invitation ? 'invitation' : 'request'} is sent. You get an email if they say yes.`
    )
    return response.redirect('/employer/contact-requests')
  }
}

const statusNow = (request: ContactRequest) =>
  contactStatus({ status: request.status, expiresAt: request.expiresAt.toJSDate() }, new Date())
