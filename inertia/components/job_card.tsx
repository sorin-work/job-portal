import { Link } from '@inertiajs/react'
import type { ReactNode } from 'react'
import {
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SENIORITIES,
  type EmploymentType,
  type RemotePolicy,
  type Seniority,
} from '@domain/job_options'
import { tagSlug } from '@domain/slug'
import { ClientLine, HouseMark } from '~/components/house'

export type JobCardData = {
  id: number
  title: string
  path: string
  company: { name: string; slug: string; isHouse: boolean }
  client: string | null
  location: string | null
  remotePolicy: RemotePolicy
  employmentType: EmploymentType
  seniority: Seniority
  salary: string | null
  tags: string[]
  publishedAt: string | null
}

export function jobFacts(
  job: Pick<JobCardData, 'location' | 'remotePolicy' | 'employmentType' | 'seniority'>
) {
  return [
    job.location,
    REMOTE_POLICIES[job.remotePolicy],
    EMPLOYMENT_TYPES[job.employmentType],
    SENIORITIES[job.seniority],
  ].filter(Boolean)
}

export function postedAgo(iso: string | null) {
  if (!iso) return ''
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return new Date(iso).toLocaleDateString()
}

export default function JobCard(props: { job: JobCardData; children?: ReactNode }) {
  const { job } = props
  return (
    <article className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm hover:border-brand-600">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div>
            <h2 className="text-lg font-semibold break-words">
              <Link href={job.path} className="hover:underline">
                {job.title}
              </Link>
            </h2>
            <Link
              href={`/companies/${job.company.slug}`}
              className="text-sm text-slate-700 hover:underline"
            >
              {job.company.name}
            </Link>
            <HouseMark company={job.company} />
            <ClientLine client={job.client} />
          </div>
        </div>
        <span className="text-xs whitespace-nowrap text-slate-500">
          {postedAgo(job.publishedAt)}
        </span>
      </div>
      <p className="mt-2 text-sm text-slate-600">{jobFacts(job).join(' · ')}</p>
      {job.salary ? <p className="mt-1 text-sm font-medium text-slate-800">{job.salary}</p> : null}
      {job.tags.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {job.tags.map((tag) => (
            <li key={tag}>
              <Link
                href={`/jobs?tag=${tagSlug(tag)}`}
                className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-200"
              >
                {tag}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {props.children ? (
        <div className="mt-3 border-t border-slate-100 pt-3">{props.children}</div>
      ) : null}
    </article>
  )
}
