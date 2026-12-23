import { Link, router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { ByMeaning } from '~/components/meaning'
import Pagination from '~/components/pagination'
import StatusBadge from '~/components/status_badge'
import { TalentFacts, TalentJob, TalentSkills } from '~/components/talent_profile'
import { Alert, Button, Card, Select, TextInput } from '~/components/ui'
import { COMPANY_CONTACT_LABELS, type ContactStatus } from '@domain/contact_requests'
import { COUNTRY_CODES, countryName } from '@domain/countries'
import { PROFILE_LIMITS } from '@domain/profile'
import type { TalentCard } from '@domain/talent'
import {
  MAX_SEARCH_SKILLS,
  cleanSkills,
  hasTalentFilters,
  talentSearchQuery,
  type TalentSearch,
} from '@domain/talent_search'

type Props =
  | { allowed: false; search: TalentSearch }
  | {
      allowed: true
      /** Why this search is not made. */
      refusal?: string
      search: TalentSearch
      candidates: Array<TalentCard & { asked: ContactStatus | null; byMeaning?: true }>
      meta: { total: number; currentPage: number; lastPage: number }
      suggestions: string[]
      /** Whether this search could use the model. */
      meaning: 'off' | 'failed' | 'used'
      searchesByMeaning: boolean
    }

const countries = COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) =>
  a.name.localeCompare(b.name)
)

function href(search: Partial<TalentSearch>) {
  const query = talentSearchQuery(search)
  return query ? `/employer/talent?${query}` : '/employer/talent'
}

function Filters(props: { search: TalentSearch; suggestions: string[]; byMeaning: boolean }) {
  const [search, setSearch] = useState(props.search)
  const [skill, setSkill] = useState('')
  const label = 'block text-sm font-semibold text-slate-700'

  function go(next: TalentSearch) {
    router.get(href({ ...next, page: 1 }))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    // A skill still in the box counts too, or it would be lost silently.
    go({ ...search, skills: cleanSkills([...search.skills, ...skill.split(',')]) })
  }

  return (
    <form onSubmit={submit} className="space-y-4" role="search">
      <div className="space-y-1">
        <label htmlFor="q" className={label}>
          Keywords
        </label>
        <TextInput
          name="q"
          type="search"
          placeholder="Title or word"
          value={search.q}
          onChange={(e) => setSearch({ ...search, q: e.target.value })}
          aria-describedby={props.byMeaning ? 'q-hint' : undefined}
        />
        {props.byMeaning ? (
          <p id="q-hint" className="text-xs text-slate-500">
            Also finds people who say it in other words. For that the words go to the AI model of
            this site. Put them in quotes to find exactly these.
          </p>
        ) : null}
      </div>
      <div className="space-y-1">
        <label htmlFor="skill" className={label}>
          {search.skills.length ? 'Add another skill' : 'Skill'}
        </label>
        <TextInput
          name="skill"
          list="skill-suggestions"
          autoComplete="off"
          maxLength={PROFILE_LIMITS.skillName}
          disabled={search.skills.length >= MAX_SEARCH_SKILLS}
          value={skill}
          onChange={(e) => setSkill(e.target.value)}
        />
        <datalist id="skill-suggestions">
          {props.suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {search.skills.length > 0 ? (
          <ul className="flex flex-wrap gap-2 pt-1 text-sm" aria-label="Skills they must have">
            {search.skills.map((name) => (
              <li key={name} className="rounded bg-brand-50 px-2 py-1 break-words text-brand-800">
                {name}
                <button
                  type="button"
                  className="ml-2 font-semibold hover:text-red-700"
                  aria-label={`Remove ${name}`}
                  onClick={() =>
                    go({ ...search, skills: search.skills.filter((other) => other !== name) })
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="space-y-1">
        <label htmlFor="years" className={label}>
          Years with each skill, at least
        </label>
        <TextInput
          name="years"
          type="number"
          min={1}
          max={PROFILE_LIMITS.skillYears}
          disabled={!search.skills.length && !skill.trim()}
          aria-describedby="years-hint"
          value={search.years ?? ''}
          onChange={(e) =>
            setSearch({ ...search, years: e.target.value ? Number(e.target.value) : null })
          }
        />
        <p id="years-hint" className="text-xs text-slate-500">
          Leaves out people who did not say how many.
        </p>
      </div>
      <div className="space-y-1">
        <label htmlFor="country" className={label}>
          Country
        </label>
        <Select
          name="country"
          value={search.country ?? ''}
          onChange={(e) => setSearch({ ...search, country: e.target.value || null })}
        >
          <option value="">Anywhere</option>
          {countries.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </Select>
      </div>
      <Button className="w-full">Search</Button>
      {hasTalentFilters(props.search) ? (
        <Link href="/employer/talent" className="block text-sm text-brand-700 hover:underline">
          Clear all filters
        </Link>
      ) : null}
    </form>
  )
}

export default function TalentIndex(props: Props) {
  if (!props.allowed) {
    return (
      <AppLayout title="Talent pool">
        <h1 className="mb-6 text-2xl font-semibold">Talent pool</h1>
        <Card>
          <p className="text-sm text-slate-700">
            Here you find people who are open to being asked. It is for companies with a published
            advert, because every request is about one.{' '}
            <Link href="/employer/jobs" className="text-brand-700 underline">
              Go to your adverts
            </Link>
            .
          </p>
        </Card>
      </AppLayout>
    )
  }

  const { search, candidates, meta } = props
  return (
    <AppLayout title="Talent pool" wide>
      <div className="grid gap-8 md:grid-cols-4">
        <aside className="md:col-span-1">
          <Filters
            key={href(search)}
            search={search}
            suggestions={props.suggestions}
            byMeaning={props.searchesByMeaning}
          />
        </aside>
        <section className="md:col-span-3">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold">Talent pool</h1>
              {props.refusal ? null : (
                <p className="text-sm text-slate-600" aria-live="polite">
                  {meta.total === 1 ? '1 person' : `${meta.total} people`}
                  {hasTalentFilters(search)
                    ? ` ${meta.total === 1 ? 'matches' : 'match'} your search`
                    : ' open to being asked'}
                  {props.meaning === 'used' && meta.total > 0
                    ? ', those who say it in other words last'
                    : props.meaning === 'failed'
                      ? ', by exact words only: the AI model cannot be asked right now'
                      : ''}
                </p>
              )}
            </div>
            <Link
              href="/employer/contact-requests"
              className="text-sm text-brand-700 hover:underline"
            >
              Your contact requests
            </Link>
          </div>

          {props.refusal ? (
            <Alert kind="info">{props.refusal}</Alert>
          ) : candidates.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-700">
                {hasTalentFilters(search)
                  ? 'Nobody matches. Try fewer skills or other words.'
                  : 'Nobody is in the pool yet.'}
              </p>
            </Card>
          ) : (
            <ul className="space-y-4">
              {candidates.map((candidate) => (
                <li key={candidate.id}>
                  <Card className="space-y-3 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-semibold break-words">
                          <Link
                            href={`/employer/talent/${candidate.id}`}
                            className="hover:underline"
                          >
                            {candidate.headline ?? 'No headline'}
                          </Link>
                        </h2>
                        <TalentFacts candidate={candidate} />
                        {candidate.byMeaning ? (
                          <ByMeaning>
                            not all of your words are there, but work close to them.
                          </ByMeaning>
                        ) : null}
                      </div>
                      {candidate.asked ? (
                        <StatusBadge
                          status={candidate.asked}
                          label={COMPANY_CONTACT_LABELS[candidate.asked]}
                        />
                      ) : null}
                    </div>
                    <TalentSkills skills={candidate.skills} more={candidate.moreSkills} />
                    {candidate.experiences.map((job, index) => (
                      <TalentJob key={index} job={job} />
                    ))}
                  </Card>
                </li>
              ))}
            </ul>
          )}

          <Pagination
            currentPage={meta.currentPage}
            lastPage={meta.lastPage}
            href={(page) => href({ ...search, page })}
          />
        </section>
      </div>
    </AppLayout>
  )
}
