import type Job from '#models/job'
import { actionsFor } from '#domain/job_lifecycle'

/**
 * Adverts as the employer pages see them: the list row and the form.
 */
export function serializeForList(job: Job) {
  return {
    applicants: Number(job.$extras.applicants ?? 0),
    newApplicants: Number(job.$extras.new_applicants ?? 0),
    id: job.id,
    title: job.title,
    status: job.status,
    location: job.location,
    client: job.client,
    remotePolicy: job.remotePolicy,
    publishedAt: job.publishedAt?.toISO() ?? null,
    expiresAt: job.expiresAt?.toISO() ?? null,
    updatedAt: (job.updatedAt ?? job.createdAt).toISO(),
    path: job.path,
    hidden: job.hiddenAt !== null,
    actions: actionsFor(job.status),
  }
}

export function serializeForForm(job: Job) {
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
    asksIdentity: job.asksIdentity,
    client: job.client ?? '',
    tags: job.tags.map((tag) => tag.name),
    requirements: job.skills,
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
