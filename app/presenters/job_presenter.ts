import type Job from '#models/job'

/**
 * The fields a job card needs, in search results, on company pages and in
 * lists of saved adverts.
 */
export function serializeJobCard(job: Job) {
  return {
    id: job.id,
    title: job.title,
    path: job.path,
    company: { name: job.company.name, slug: job.company.slug, isHouse: job.company.isHouse },
    client: job.client,
    location: job.location,
    remotePolicy: job.remotePolicy,
    employmentType: job.employmentType,
    seniority: job.seniority,
    salary: job.salaryText,
    tags: job.tags?.map((tag) => tag.name) ?? [],
    publishedAt: job.publishedAt?.toISO() ?? null,
  }
}
