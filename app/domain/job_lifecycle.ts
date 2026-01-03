import type { JobStatus } from './job_options.js'

export type JobAction = 'publish' | 'close' | 'reopen' | 'delete'

/**
 * Draft -> published -> closed, and published -> expired when the advert
 * runs out (done by the scheduler). Closed and expired adverts can be put
 * back up, which starts a new run. Only drafts can be deleted: once people
 * may have applied, the advert stays as the record of what they applied to.
 */
const allowed: Record<JobAction, JobStatus[]> = {
  publish: ['draft'],
  close: ['published'],
  reopen: ['closed', 'expired'],
  delete: ['draft'],
}

export function canDo(action: JobAction, status: JobStatus) {
  return allowed[action].includes(status)
}

export function actionsFor(status: JobStatus): JobAction[] {
  return (Object.keys(allowed) as JobAction[]).filter((action) => canDo(action, status))
}
