import { router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import { CURRENCIES, EMPLOYMENT_TYPES, REMOTE_POLICIES, SENIORITIES } from '@domain/job_options'
import { jobSearchQuery, type JobSearch } from '@domain/job_search'
import { Button, Select, TextInput } from '~/components/ui'

function Checks<K extends string>(props: {
  legend: string
  options: Record<K, string>
  value: K[]
  onChange: (value: K[]) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-semibold text-slate-700">{props.legend}</legend>
      {(Object.entries(props.options) as Array<[K, string]>).map(([key, label]) => (
        <label key={key} className="flex items-center gap-2 py-0.5 text-sm">
          <input
            type="checkbox"
            checked={props.value.includes(key)}
            onChange={(e) =>
              props.onChange(
                e.target.checked ? [...props.value, key] : props.value.filter((v) => v !== key)
              )
            }
          />
          {label}
        </label>
      ))}
    </fieldset>
  )
}

export function searchHref(search: Partial<JobSearch>) {
  const query = jobSearchQuery(search)
  return query ? `/jobs?${query}` : '/jobs'
}

export default function SearchFilters(props: { search: JobSearch; children?: React.ReactNode }) {
  const [search, setSearch] = useState<JobSearch>(props.search)

  function go(next: JobSearch) {
    router.get(searchHref({ ...next, page: 1 }), {}, { preserveScroll: false })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    go(search)
  }

  function update<K extends keyof JobSearch>(key: K, value: JobSearch[K], apply = false) {
    const next = { ...search, [key]: value }
    setSearch(next)
    if (apply) go(next)
  }

  return (
    <form onSubmit={submit} className="space-y-5" role="search">
      <div className="space-y-2">
        <label htmlFor="q" className="block text-sm font-semibold text-slate-700">
          Keywords
        </label>
        <TextInput
          name="q"
          type="search"
          placeholder="Title, skill or word"
          value={search.q}
          onChange={(e) => update('q', e.target.value)}
        />
        <label htmlFor="location" className="block text-sm font-semibold text-slate-700">
          Location
        </label>
        <TextInput
          name="location"
          placeholder="City or country"
          value={search.location}
          onChange={(e) => update('location', e.target.value)}
        />
        <Button className="w-full">Search</Button>
      </div>

      <Checks
        legend="Remote"
        options={REMOTE_POLICIES}
        value={search.remote}
        onChange={(v) => update('remote', v, true)}
      />
      <Checks
        legend="Employment"
        options={EMPLOYMENT_TYPES}
        value={search.type}
        onChange={(v) => update('type', v, true)}
      />
      <Checks
        legend="Seniority"
        options={SENIORITIES}
        value={search.seniority}
        onChange={(v) => update('seniority', v, true)}
      />

      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-slate-700">Yearly salary from</legend>
        <div className="flex gap-2">
          <TextInput
            name="salary_min"
            type="number"
            min={0}
            step={1000}
            value={search.salaryMin ?? ''}
            onChange={(e) => update('salaryMin', e.target.value ? Number(e.target.value) : null)}
          />
          <Select
            name="currency"
            className="w-24"
            value={search.currency ?? 'EUR'}
            onChange={(e) => update('currency', e.target.value as JobSearch['currency'])}
          >
            {CURRENCIES.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </Select>
        </div>
      </fieldset>

      {props.children}
    </form>
  )
}
