import { Link, router, usePage } from '@inertiajs/react'
import type { PageProps } from '~/types'
import AppLayout from '~/layouts/app_layout'
import { Alert, Card } from '~/components/ui'
import { jobFacts, postedAgo, type JobCardData } from '~/components/job_card'

type Props = {
  job: JobCardData & {
    descriptionHtml: string
    status: string
    isOpen: boolean
    expiresAt: string | null
    saved: boolean
    applicationId: number | null
    company: JobCardData['company'] & {
      website: string | null
      about: string | null
      location: string | null
    }
  }
}

export default function JobShow({ job }: Props) {
  const { user } = usePage<PageProps>().props
  return (
    <AppLayout title={`${job.title} at ${job.company.name}`}>
      {job.status === 'draft' ? (
        <div className="mb-4">
          <Alert kind="info">This is a preview of a draft. Only your company can see it.</Alert>
        </div>
      ) : !job.isOpen ? (
        <div className="mb-4">
          <Alert kind="info">This advert is closed and does not take applications any more.</Alert>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <div className="md:col-span-2">
          <h1 className="text-3xl font-semibold">{job.title}</h1>
          <Link
            href={`/companies/${job.company.slug}`}
            className="mt-1 inline-block text-slate-700 hover:underline"
          >
            {job.company.name}
          </Link>
          <p className="mt-2 text-sm text-slate-600">{jobFacts(job).join(' · ')}</p>
          {job.salary ? <p className="mt-1 font-medium">{job.salary}</p> : null}

          <div
            className="prose-job mt-6 space-y-3 text-slate-800"
            dangerouslySetInnerHTML={{ __html: job.descriptionHtml }}
          />

          {job.tags.length > 0 ? (
            <ul className="mt-6 flex flex-wrap gap-1.5">
              {job.tags.map((tag) => (
                <li key={tag} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {tag}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <aside className="space-y-4">
          <Card>
            {job.applicationId ? (
              <Link
                href={`/applications/${job.applicationId}`}
                className="mb-3 block rounded-md border border-green-300 bg-green-50 px-4 py-2 text-center text-sm font-medium text-green-900"
              >
                You applied. See your application
              </Link>
            ) : job.isOpen ? (
              user?.role === 'employer' || user?.role === 'admin' ? null : (
                <Link
                  href={`${job.path}/apply`}
                  className="mb-3 block rounded-md bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand-700"
                >
                  Apply now
                </Link>
              )
            ) : null}
            {user?.role === 'candidate' && job.isOpen ? (
              <button
                type="button"
                className="mb-3 block w-full rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
                aria-pressed={job.saved}
                onClick={() =>
                  job.saved
                    ? router.delete(`${job.path}/save`, { preserveScroll: true })
                    : router.post(`${job.path}/save`, {}, { preserveScroll: true })
                }
              >
                {job.saved ? 'Saved' : 'Save for later'}
              </button>
            ) : null}
            <p className="text-sm text-slate-600">Posted {postedAgo(job.publishedAt)}</p>
            {job.isOpen && job.expiresAt ? (
              <p className="text-sm text-slate-600">
                Open until {new Date(job.expiresAt).toLocaleDateString()}
              </p>
            ) : null}
          </Card>
          <Card>
            <h2 className="font-semibold">
              <Link href={`/companies/${job.company.slug}`} className="hover:underline">
                {job.company.name}
              </Link>
            </h2>
            {job.company.location ? (
              <p className="text-sm text-slate-600">{job.company.location}</p>
            ) : null}
            {job.company.about ? (
              <p className="mt-2 text-sm whitespace-pre-line text-slate-700">{job.company.about}</p>
            ) : null}
            {job.company.website ? (
              <a
                href={job.company.website}
                rel="nofollow noopener"
                target="_blank"
                className="mt-2 inline-block text-sm text-brand-700 hover:underline"
              >
                Website
              </a>
            ) : null}
          </Card>
        </aside>
      </div>
    </AppLayout>
  )
}
