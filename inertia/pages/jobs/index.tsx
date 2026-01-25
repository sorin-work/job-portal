import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import JobCard, { type JobCardData } from '~/components/job_card'
import Pagination from '~/components/pagination'
import SearchFilters, { searchHref } from '~/components/search_filters'
import { Card, Select } from '~/components/ui'
import { hasFilters, type JobSearch } from '@domain/job_search'

type Props = {
  search: JobSearch
  tagName: string | null
  jobs: JobCardData[]
  meta: { total: number; currentPage: number; lastPage: number }
}

export default function JobsIndex(props: Props) {
  const { search } = props
  const filtered = hasFilters(search)

  return (
    <AppLayout title={search.q ? `Jobs: ${search.q}` : 'Jobs'} wide>
      <div className="grid gap-8 md:grid-cols-4">
        <aside className="md:col-span-1">
          <SearchFilters key={searchHref(search)} search={search}>
            {filtered ? (
              <Link href="/jobs" className="block text-sm text-brand-700 hover:underline">
                Clear all filters
              </Link>
            ) : null}
          </SearchFilters>
        </aside>

        <section className="md:col-span-3">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold">
                {props.tagName ? `${props.tagName} jobs` : 'Jobs'}
              </h1>
              <p className="text-sm text-slate-600" aria-live="polite">
                {props.meta.total === 1 ? '1 advert' : `${props.meta.total} adverts`}
                {filtered ? ' match your search' : ' open now'}
              </p>
            </div>
            {search.q ? (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Sort by
                <Select
                  name="sort"
                  className="w-36"
                  value={search.sort}
                  onChange={(e) =>
                    router.get(
                      searchHref({ ...search, sort: e.target.value as JobSearch['sort'], page: 1 })
                    )
                  }
                >
                  <option value="relevance">Best match</option>
                  <option value="newest">Newest</option>
                </Select>
              </label>
            ) : null}
          </div>

          {props.jobs.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-700">
                No adverts match. Try fewer filters or other words.
              </p>
            </Card>
          ) : (
            <div className="space-y-4">
              {props.jobs.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </div>
          )}

          <Pagination
            currentPage={props.meta.currentPage}
            lastPage={props.meta.lastPage}
            href={(page) => searchHref({ ...search, page })}
          />
        </section>
      </div>
    </AppLayout>
  )
}
