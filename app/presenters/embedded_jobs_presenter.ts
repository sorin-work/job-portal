import type Job from '#models/job'
import { fromSitePath } from '#domain/embedded_jobs'
import { clientLine } from '#domain/house'
import { jobFacts } from '#domain/job_options'
import { jobSummary } from '#presenters/public_api_presenter'
import { absoluteUrl } from '#services/links'

/** One line of the framed list. The company is left out: it is its own site. */
export function framedJob(job: Job) {
  return {
    title: job.title,
    url: absoluteUrl(fromSitePath(job.path)),
    client: clientLine(job.client),
    facts: jobFacts(job).join(' · '),
    salary: job.salaryText,
  }
}

/**
 * One advert of the open JSON list, in the words of the public API. Field by
 * field, and only what everybody reads on the page of the advert: `jobSummary`
 * also says things that are for the company alone.
 */
export function openJob(job: Job) {
  const summary = jobSummary(job)
  return {
    id: summary.id,
    title: summary.title,
    url: absoluteUrl(fromSitePath(job.path)),
    company: job.company.name,
    client: summary.client,
    location: summary.location,
    workplace: summary.workplace,
    employment_type: summary.employment_type,
    level: summary.level,
    salary: summary.salary,
    skills: summary.skills,
    published_at: summary.published_at,
    ends_at: summary.ends_at,
  }
}
