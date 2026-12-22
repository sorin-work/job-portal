import type AuditLog from '#models/audit_log'
import { adminHat, describeAction } from '#domain/audit'

export function serializeAudit(entry: AuditLog) {
  return {
    id: entry.id,
    at: entry.createdAt.toISO(),
    actor: entry.actorEmail ?? 'System',
    actorRole: entry.actorRole,
    hat: adminHat(entry.action, entry.actorRole),
    action: entry.action,
    description: describeAction(entry.action),
    subject: entry.subjectType ? `${entry.subjectType} #${entry.subjectId}` : null,
    meta: entry.meta,
    companyId: entry.companyId,
  }
}
