import type { HttpContext } from '@adonisjs/core/http'
import { errors as vineErrors } from '@vinejs/vine'
import CompanyLlmConnection from '#models/company_llm_connection'
import { lastMonths, parseMonth, pricesFrom, pricesInDollars } from '#domain/llm_usage'
import { audit } from '#services/audit'
import { budgetOf } from '#services/llm/budget'
import { forgetOwnConnection, toOwnTarget } from '#services/llm/company_connection'
import { testConnection } from '#services/llm/index'
import { encryptKey } from '#services/llm/keys'
import { companyUsage } from '#services/llm/usage_report'
import { serializeOwnConnection } from '#presenters/llm_presenter'
import { ownConnectionValidator } from '#validators/llm'

type Fields = Awaited<ReturnType<typeof ownConnectionValidator.validate>>
const PAGE = '/employer/usage'

/**
 * What the company used of the AI models and what it may use, and the model
 * it can bring itself. For owners: it is about money, and about a key.
 */
export default class UsageController {
  async show(ctx: HttpContext) {
    const { inertia, request, company, membership, response, auth } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can see the AI usage.')
    const now = new Date()
    const month = parseMonth(request.input('month'), now)
    const connection = await CompanyLlmConnection.find(company.id)
    return inertia.render('employer/usage', {
      month,
      months: lastMonths(now, 12),
      budget: await budgetOf(company.id, now),
      usage: await companyUsage(company.id, month),
      connection: connection ? serializeOwnConnection(connection) : null,
      canConnect: auth.user!.isVerified && !company.isSuspended,
    })
  }

  async save(ctx: HttpContext) {
    const { response, company, session } = ctx
    const refusal = this.#refusal(ctx)
    if (refusal) return response.forbidden(refusal)
    const current = await CompanyLlmConnection.find(company.id)
    const fields = await this.#validate(ctx, current)
    if (!fields) return

    const { apiKey, removeKey, inputPrice, outputPrice, ...columns } = fields
    const connection = current ?? new CompanyLlmConnection().merge({ companyId: company.id })
    connection.merge({ ...columns, ...pricesFrom(fields) })
    let key = connection.apiKey ? 'kept' : 'none'
    if (apiKey) {
      connection.apiKey = encryptKey(apiKey)
      key = 'new'
    } else if (removeKey || !current) {
      connection.apiKey = null
      if (removeKey) key = 'removed'
    }
    await connection.save()
    await audit(ctx, 'company.llm_save', {
      companyId: company.id,
      meta: { ...this.#place(connection), key, ...pricesInDollars(connection) },
    })
    session.flash('success', 'Your own model is saved and used from now on. Try "Say hello" next.')
    return response.redirect().toPath(PAGE)
  }

  async remove(ctx: HttpContext) {
    const { response, company, session } = ctx
    // Taking a key back is possible for a suspended company as well.
    if (!ctx.membership.isOwner) return response.forbidden('Only owners can do this.')
    const connection = await CompanyLlmConnection.find(company.id)
    if (connection) {
      await forgetOwnConnection(company.id)
      await audit(ctx, 'company.llm_remove', {
        companyId: company.id,
        meta: this.#place(connection),
      })
      session.flash('success', 'Your own model and its key are removed.')
    }
    return response.redirect().toPath(PAGE)
  }

  async test(ctx: HttpContext) {
    const { response, company, session } = ctx
    const refusal = this.#refusal(ctx)
    if (refusal) return response.forbidden(refusal)
    const connection = await CompanyLlmConnection.findOrFail(company.id)
    const target = toOwnTarget(connection)
    if (connection.apiKey && target.apiKey === null) {
      session.flash('error', 'The saved key cannot be read any more. Enter it again.')
      return response.redirect().toPath(PAGE)
    }
    const { ok, text, durationMs } = await testConnection(target, { companyId: company.id })
    await audit(ctx, 'company.llm_test', {
      companyId: company.id,
      meta: { ...this.#place(connection), ok },
    })
    if (ok) {
      const seconds = (durationMs / 1000).toFixed(1)
      session.flash('success', `Your model answered in ${seconds} s: ${text}`)
    } else session.flash('error', `Your model did not answer. ${text}`)
    return response.redirect().toPath(PAGE)
  }

  #refusal({ membership, company }: HttpContext) {
    if (!membership.isOwner) return 'Only owners can do this.'
    return company.isSuspended ? 'Your company is suspended.' : null
  }

  /**
   * The checked form, or null after sending the owner back to it. By hand,
   * because the default puts the whole form with the key into the session.
   */
  async #validate(ctx: HttpContext, current: CompanyLlmConnection | null): Promise<Fields | null> {
    try {
      const fields = await ctx.request.validateUsing(ownConnectionValidator)
      // Otherwise another owner could have the saved key sent to a server of theirs.
      const moved =
        current?.apiKey && new URL(current.baseUrl).origin !== new URL(fields.baseUrl).origin
      if (moved && !fields.apiKey && !fields.removeKey) {
        throw new vineErrors.E_VALIDATION_ERROR([
          {
            field: 'apiKey',
            rule: 'moved',
            message: 'The address leads to another server. Enter its key, or remove the saved one.',
          },
        ])
      }
      return fields
    } catch (error) {
      if (!(error instanceof vineErrors.E_VALIDATION_ERROR)) throw error
      ctx.session.flashValidationErrors(error)
      ctx.session.flashExcept(['_csrf', 'apiKey'])
      ctx.response.redirect().toPath(PAGE)
      return null
    }
  }

  #place(connection: CompanyLlmConnection) {
    return { server: new URL(connection.baseUrl).host, model: connection.model }
  }
}
