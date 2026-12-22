import { clientLine } from './house.js'
import type { EmploymentType, RemotePolicy, SalaryPeriod } from './job_options.js'

export type PageMeta = {
  title: string
  description: string
  canonical?: string
  robots?: string
  type?: 'website' | 'article'
  jsonLd?: string
}

export type JobPostingInput = {
  title: string
  descriptionHtml: string
  url: string
  publishedAt: string | null
  expiresAt: string | null
  employmentType: EmploymentType
  remotePolicy: RemotePolicy
  location: string | null
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string | null
  salaryPeriod: SalaryPeriod | null
  client?: string | null
  company: { name: string; url: string; website: string | null }
}

const schemaEmploymentType: Record<EmploymentType, string> = {
  full_time: 'FULL_TIME',
  part_time: 'PART_TIME',
  contract: 'CONTRACTOR',
  temporary: 'TEMPORARY',
  internship: 'INTERN',
}

const schemaUnit: Record<SalaryPeriod, string> = { year: 'YEAR', month: 'MONTH', hour: 'HOUR' }

/**
 * schema.org JobPosting, the structured data search engines read for job
 * listings. Remote adverts say so with jobLocationType; a location, when
 * given, is passed as written because adverts do not store a postal address.
 * The organisation is always the company that posted the advert and takes the
 * applications; a client it works for is only described.
 */
export function jobPostingJsonLd(job: JobPostingInput) {
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    'title': job.title,
    'description': job.descriptionHtml,
    'url': job.url,
    'employmentType': schemaEmploymentType[job.employmentType],
    'hiringOrganization': {
      '@type': 'Organization',
      'name': job.company.name,
      'sameAs': job.company.website ?? job.company.url,
    },
  }
  const client = clientLine(job.client ?? null)
  if (client) data.disambiguatingDescription = client
  if (job.publishedAt) data.datePosted = job.publishedAt.slice(0, 10)
  if (job.expiresAt) data.validThrough = job.expiresAt
  if (job.remotePolicy === 'remote') data.jobLocationType = 'TELECOMMUTE'
  if (job.location) {
    data.jobLocation = {
      '@type': 'Place',
      'address': { '@type': 'PostalAddress', 'addressLocality': job.location },
    }
  }
  if (job.salaryCurrency && (job.salaryMin !== null || job.salaryMax !== null)) {
    const value: Record<string, unknown> = {
      '@type': 'QuantitativeValue',
      'unitText': schemaUnit[job.salaryPeriod ?? 'year'],
    }
    if (job.salaryMin !== null) value.minValue = job.salaryMin
    if (job.salaryMax !== null) value.maxValue = job.salaryMax
    data.baseSalary = { '@type': 'MonetaryAmount', 'currency': job.salaryCurrency, value }
  }
  return data
}

/**
 * JSON for a <script type="application/ld+json"> block. "<" is escaped so
 * that text like "</script>" in a description cannot end the block.
 */
export function safeJsonLd(data: unknown) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}
