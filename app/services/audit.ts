import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import AuditLog from '#models/audit_log'
import { cleanMeta, type AuditAction } from '#domain/audit'

type Subject = { type: string; id: number }

/**
 * Adds an entry to the audit log. A failure to write it is logged, not
 * thrown: the action itself already happened.
 */
export async function audit(
  ctx: HttpContext,
  action: AuditAction,
  options: { companyId?: number | null; subject?: Subject; meta?: Record<string, unknown> } = {}
) {
  const actor = ctx.auth?.user
  try {
    await AuditLog.create({
      actorId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      actorRole: actor?.role ?? null,
      companyId: options.companyId ?? null,
      action,
      subjectType: options.subject?.type ?? null,
      subjectId: options.subject?.id ?? null,
      meta: cleanMeta(options.meta ?? {}),
      ip: ctx.request.ip(),
    })
  } catch (error) {
    logger.error({ err: error, action }, 'could not write the audit log')
  }
}
