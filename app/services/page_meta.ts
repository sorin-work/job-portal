import type Job from '#models/job'
import type Company from '#models/company'
import { markdownToText } from '#domain/markdown'
import { companyWithClient } from '#domain/house'
import { jobPostingJsonLd, safeJsonLd, type PageMeta } from '#domain/seo'
import { formatSalary } from '#domain/salary'
import { absoluteUrl } from '#services/links'

/**
 * Meta tags rendered into the HTML by the server, so search engines and link
 * previews see them without running the React app.
 */
export function jobMeta(job: Job): PageMeta {
  const salary = formatSalary({
    min: job.salaryMin,
    max: job.salaryMax,
    currency: job.salaryCurrency,
    period: job.salaryPeriod,
  })
  const intro = [companyWithClient(job.company.name, job.client), job.location, salary]
    .filter(Boolean)
    .join(' · ')
  return {
    title: `${job.title} at ${job.company.name}`,
    description: `${intro}. ${markdownToText(job.description, 160)}`,
    canonical: absoluteUrl(job.path),
    type: 'article',
    // Closed adverts keep their page for people with the link, but should
    // drop out of search results.
    robots: job.isOpen ? 'index, follow' : 'noindex, follow',
    jsonLd: job.isOpen
      ? safeJsonLd(
          jobPostingJsonLd({
            title: job.title,
            descriptionHtml: job.descriptionHtml,
            url: absoluteUrl(job.path),
            publishedAt: job.publishedAt?.toISO() ?? null,
            expiresAt: job.expiresAt?.toISO() ?? null,
            employmentType: job.employmentType,
            remotePolicy: job.remotePolicy,
            location: job.location,
            salaryMin: job.salaryMin,
            salaryMax: job.salaryMax,
            salaryCurrency: job.salaryCurrency,
            salaryPeriod: job.salaryPeriod,
            client: job.client,
            company: {
              name: job.company.name,
              url: absoluteUrl(`/companies/${job.company.slug}`),
              website: job.company.website,
            },
          })
        )
      : undefined,
  }
}

export function companyMeta(company: Company, openJobs: number): PageMeta {
  return {
    title: `Jobs at ${company.name}`,
    description:
      `${company.name} has ${openJobs === 1 ? 'one open advert' : `${openJobs} open adverts`}. ${
        company.about ? markdownToText(company.about, 140) : ''
      }`.trim(),
    canonical: absoluteUrl(`/companies/${company.slug}`),
  }
}

export function jobListMeta(filtered: boolean, page: number, tagName?: string | null): PageMeta {
  return {
    title: tagName ? `${tagName} jobs` : 'Jobs',
    description: 'Open job adverts: search by words, location, remote work, seniority and salary.',
    canonical: absoluteUrl(page > 1 && !filtered ? `/jobs?page=${page}` : '/jobs'),
    // Every filter combination is its own address; only the plain list is
    // worth indexing.
    robots: filtered ? 'noindex, follow' : 'index, follow',
  }
}
