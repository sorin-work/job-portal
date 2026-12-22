import type { HttpContext } from '@adonisjs/core/http'
import { renderMarkdown } from '#domain/markdown'
import type { AuditAction } from '#domain/audit'
import { checkAdvert, draftAdvert } from '#services/advert_drafting'
import { audit } from '#services/audit'
import { LlmError, LlmUnavailable, llmAvailable } from '#services/llm/index'
import { checkAdvertValidator, draftNotesValidator } from '#validators/advert_drafting'

/**
 * Both answer JSON to the advert form, which stays open while they work.
 * Nothing is saved, and the audit log only learns that somebody asked.
 */
export default class AdvertDraftingController {
  async draft(ctx: HttpContext) {
    const { notes } = await ctx.request.validateUsing(draftNotesValidator)
    return this.#ask(ctx, 'job.draft_ai', async () => {
      const draft = await draftAdvert(notes, ctx.company.name)
      return { draft, descriptionHtml: renderMarkdown(draft.description) }
    })
  }

  async check(ctx: HttpContext) {
    const { title, description, questions } = await ctx.request.validateUsing(checkAdvertValidator)
    return this.#ask(ctx, 'job.check_ai', () =>
      checkAdvert({ title: title ?? '', description, questions: questions ?? [] })
    )
  }

  async #ask<Answer>(ctx: HttpContext, action: AuditAction, ask: () => Promise<Answer>) {
    const { company, response } = ctx
    if (company.isSuspended) {
      return response.forbidden({ message: 'Your company is suspended.' })
    }
    try {
      if (!(await llmAvailable('drafting'))) throw new LlmUnavailable()
      const answer = await ask()
      await audit(ctx, action, { companyId: company.id, meta: { answered: true } })
      return answer
    } catch (error) {
      if (!(error instanceof LlmError)) throw error
      if (!(error instanceof LlmUnavailable)) {
        await audit(ctx, action, { companyId: company.id, meta: { answered: false } })
      }
      return response.status(error.status).send({ message: error.message })
    }
  }
}
