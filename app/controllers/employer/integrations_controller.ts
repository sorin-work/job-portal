import type { HttpContext } from '@adonisjs/core/http'
import ApiToken from '#models/api_token'
import Webhook from '#models/webhook'
import { TOKEN_PREFIX, endOfDay, parseId } from '#domain/public_api'
import { audit } from '#services/audit'
import { TooManyTokens, issueToken, tokensOf } from '#services/public_api/tokens'
import { apiTokenValidator } from '#validators/public_api'

/** Tokens that do not work any more, for a look back. */
const ENDED_SHOWN = 10

/**
 * Whether somebody may give our data to other programs, or why not. Only
 * owners: it is about everybody who applied.
 */
export function refusal({ membership, company }: HttpContext): string | null {
  if (!membership.isOwner) return 'Only owners can do this.'
  return company.isSuspended ? 'Your company is suspended.' : null
}

/** The tokens of a company and the list of its webhooks. */
export default class IntegrationsController {
  async show({ inertia, company, membership, auth, response }: HttpContext) {
    if (!membership.isOwner) return response.forbidden('Only owners can see this page.')
    const tokens = await tokensOf(company.id)
    const ended = tokens.filter(({ state }) => state !== 'active').slice(0, ENDED_SHOWN)
    const shown = [...tokens.filter(({ state }) => state === 'active'), ...ended]
    const webhooks = await Webhook.query()
      .where({ company_id: company.id, service: 'program' })
      .orderBy('id')
    return inertia.render('employer/integrations/index', {
      tokens: shown.map(({ row, state }) => ({
        id: row.id,
        name: row.name,
        start: TOKEN_PREFIX + row.handle,
        scopes: row.scopes,
        state,
        madeBy: row.createdBy?.fullName ?? null,
        createdAt: row.createdAt.toISO(),
        lastUsedAt: row.lastUsedAt?.toISO() ?? null,
        expiresAt: row.expiresAt?.toISO() ?? null,
      })),
      webhooks: webhooks.map((webhook) => ({
        id: webhook.id,
        url: webhook.url,
        events: webhook.events,
        off: webhook.offReason,
        failingSince: webhook.failingSince?.toISO() ?? null,
      })),
      canAdd: auth.user!.isVerified && !company.isSuspended,
    })
  }

  /**
   * Answers with JSON and not with a page: page props are kept in the history
   * of the browser, and flash messages in a cookie.
   */
  async createToken(ctx: HttpContext) {
    const { request, response, company, auth } = ctx
    const refused = refusal(ctx)
    if (refused) return response.forbidden({ message: refused })
    const { name, scopes, endsOn } = await request.validateUsing(apiTokenValidator)
    try {
      const { token, row } = await issueToken(company, auth.user!, {
        name,
        scopes,
        expiresAt: endsOn ? endOfDay(endsOn) : null,
      })
      await audit(ctx, 'company.api_token_create', {
        companyId: company.id,
        subject: { type: 'api_token', id: row.id },
        meta: { name, scopes: scopes.join(' '), ends: endsOn ?? null },
      })
      response.header('cache-control', 'no-store')
      return { token }
    } catch (error) {
      if (!(error instanceof TooManyTokens)) throw error
      return response.unprocessableEntity({ message: error.message })
    }
  }

  async revokeToken(ctx: HttpContext) {
    const { params, response, company, membership, session } = ctx
    if (!membership.isOwner) return response.forbidden('Only owners can do this.')
    const token = await ApiToken.query()
      .where('company_id', company.id)
      .where('id', parseId(params.id) ?? 0)
      .firstOrFail()
    const revoked = await ApiToken.query()
      .where('id', token.id)
      .whereNull('revoked_at')
      .update({ revoked_at: new Date() })
    if (Number(revoked) > 0) {
      await audit(ctx, 'company.api_token_revoke', {
        companyId: company.id,
        subject: { type: 'api_token', id: token.id },
        meta: { name: token.name },
      })
    }
    session.flash('success', `The token "${token.name}" does not work any more.`)
    return response.redirect().toPath('/employer/api')
  }
}
