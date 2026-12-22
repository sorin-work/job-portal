import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Card, Select, cx } from '~/components/ui'
import Pagination from '~/components/pagination'
import { router } from '@inertiajs/react'
import StatusBadge from '~/components/status_badge'
import { AvailabilityFilters, AvailabilityNote } from '~/components/work_preferences'
import { STAGE_LABELS, STAGES } from '@domain/pipeline'
import { availabilityParams, type AvailabilityFilter } from '@domain/availability'

type Row = {
  id: number
  name: string
  headline: string | null
  status: keyof typeof STAGE_LABELS
  createdAt: string
  rating: number | null
  availableFrom: string | null
  hoursPerWeek: number | null
}

type Props = {
  job: { id: number; title: string; status: string; path: string }
  stage: string | null
  sort: 'newest' | 'rating'
  q: string
  availability: AvailabilityFilter & { leftOut: number }
  meta: { currentPage: number; lastPage: number }
  counts: Record<string, number>
  applications: Row[]
}

export default function Applicants(props: Props) {
  const total = Object.values(props.counts).reduce((a, b) => a + b, 0)
  const tabs: Array<[string | null, string]> = [
    [null, 'All'],
    ...STAGES.map((stage) => [stage, STAGE_LABELS[stage]] as [string, string]),
    ['withdrawn', STAGE_LABELS.withdrawn],
  ]
  const base = `/employer/jobs/${props.job.id}/applicants`
  const href = (changes: Record<string, string | number | null>) => {
    const params = new URLSearchParams()
    const values = {
      stage: props.stage,
      sort: props.sort,
      q: props.q,
      page: 1,
      ...availabilityParams(props.availability),
      ...changes,
    }
    if (values.stage) params.set('stage', String(values.stage))
    if (values.sort === 'rating') params.set('sort', 'rating')
    if (values.q) params.set('q', String(values.q))
    if (values.start_by) params.set('start_by', String(values.start_by))
    if (values.min_hours) params.set('min_hours', String(values.min_hours))
    if (Number(values.page) > 1) params.set('page', String(values.page))
    const query = params.toString()
    return query ? `${base}?${query}` : base
  }

  return (
    <AppLayout title={`Applicants: ${props.job.title}`} wide>
      <Link href="/employer/jobs" className="text-sm text-brand-700 hover:underline">
        Your adverts
      </Link>
      <h1 className="mb-1 text-2xl font-semibold">{props.job.title}</h1>
      <p className="mb-6 text-sm text-slate-600">
        <StatusBadge status={props.job.status} /> · {total} applicants ·{' '}
        <Link
          href={`/employer/jobs/${props.job.id}/edit`}
          className="text-brand-700 hover:underline"
        >
          Edit the advert
        </Link>{' '}
        ·{' '}
        <a
          href={`/employer/jobs/${props.job.id}/applicants.csv`}
          className="text-brand-700 hover:underline"
        >
          Download as CSV
        </a>
      </p>

      <nav className="mb-4 flex flex-wrap gap-4 border-b border-slate-200 text-sm">
        {tabs.map(([key, label]) => (
          <Link
            key={label}
            href={href({ stage: key })}
            className={cx(
              '-mb-px border-b-2 px-1 pb-2',
              props.stage === key
                ? 'border-brand-600 font-medium text-brand-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            )}
          >
            {label} ({key ? (props.counts[key] ?? 0) : total})
          </Link>
        ))}
      </nav>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            const value = new FormData(e.currentTarget).get('q')
            router.get(href({ q: String(value ?? '') }))
          }}
        >
          <input
            name="q"
            type="search"
            aria-label="Find an applicant by name"
            placeholder="Find by name"
            defaultValue={props.q}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
        </form>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Sort by
          <Select
            name="sort"
            className="w-40"
            value={props.sort}
            onChange={(e) => router.get(href({ sort: e.target.value }))}
          >
            <option value="newest">Newest first</option>
            <option value="rating">Team rating</option>
          </Select>
        </label>
      </div>

      <AvailabilityFilters filter={props.availability} href={href} />

      {props.applications.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">No applicants here.</p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {props.applications.map((application) => (
              <li key={application.id}>
                <Link
                  href={`/employer/applications/${application.id}`}
                  className="flex items-center justify-between px-5 py-3 hover:bg-slate-50"
                >
                  <span>
                    <span className="font-medium">{application.name}</span>
                    {application.headline ? (
                      <span className="block text-sm text-slate-600">{application.headline}</span>
                    ) : null}
                    <AvailabilityNote applicant={application} filter={props.availability} />
                  </span>
                  <span className="flex items-center gap-4 text-sm text-slate-500">
                    {application.rating !== null ? (
                      <span className="text-amber-600" title="Team average">
                        ★ {application.rating}
                      </span>
                    ) : null}
                    {new Date(application.createdAt).toLocaleDateString()}
                    <StatusBadge
                      status={application.status}
                      label={STAGE_LABELS[application.status]}
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pagination
        currentPage={props.meta.currentPage}
        lastPage={props.meta.lastPage}
        href={(page) => href({ page })}
      />
    </AppLayout>
  )
}
