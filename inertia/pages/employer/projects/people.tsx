import { Link, router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { MatchLine } from '~/components/match_summary'
import Pagination from '~/components/pagination'
import ChoiceHeader, { type ProjectSummary } from '~/components/project_choice'
import { SameTime } from '~/components/project_places'
import StatusBadge from '~/components/status_badge'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import { PostFailed, postJson } from '~/lib/post_json'
import { calendarDate } from '@domain/availability'
import type { Match } from '@domain/matching'
import { STAGES, STAGE_LABELS } from '@domain/pipeline'
import {
  PROJECT_LIMITS,
  addDays,
  defaultStart,
  listNames,
  unofferedPlaces,
  type Period,
} from '@domain/projects'

type Person = {
  type: 'application' | 'contact'
  id: number
  page: string
  name: string
  since: string
  application: { status: keyof typeof STAGE_LABELS; jobTitle: string } | null
  /** Why no place can be offered; goes on after the name. */
  problem: string | null
  match: Match
  elsewhere: Array<Period & { title: string }>
}

type Props = {
  project: ProjectSummary
  stage: string | null
  everybody: boolean
  counts: { free: number; everybody: number }
  people: Person[]
  meta: { currentPage: number; lastPage: number }
}

type Result = { offered: string[]; leftOut: Array<{ name: string; reason: string }> }

const keyOf = (person: Person) => `${person.type}:${person.id}`

function ResultNote({ result }: { result: Result }) {
  const { offered, leftOut } = result
  return (
    <div className="mb-6 space-y-3">
      {offered.length > 0 ? (
        <Alert kind="success">
          {listNames(offered, 5)} {offered.length === 1 ? 'gets' : 'get'} an email with the offer.
        </Alert>
      ) : (
        <Alert kind="error">Nobody was offered a place.</Alert>
      )}
      {leftOut.length > 0 ? (
        <Card className="p-5">
          <h2 className="mb-2 font-semibold">
            Left out ({leftOut.length} of {leftOut.length + offered.length})
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {leftOut.map(({ name, reason }, index) => (
              <li key={index} className="break-words">
                <span className="font-medium">{name}</span> {reason}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}

function OfferForm(props: {
  project: ProjectSummary
  chosen: Person[]
  onDone: (result: Result) => void
}) {
  const { project, chosen } = props
  const [answerBy, setAnswerBy] = useState(() => {
    const latest = addDays(calendarDate(), PROJECT_LIMITS.answerDays)
    return project.endsOn && project.endsOn < latest ? project.endsOn : latest
  })
  const [startsOn, setStartsOn] = useState(
    () => defaultStart(project, answerBy) ?? project.startsOn
  )
  const [moreThanOpen, setMoreThanOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const free = unofferedPlaces(project.counts)
  const tooMany = chosen.length > free

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSending(true)
    setError(null)
    const ids = (type: Person['type']) =>
      chosen.filter((person) => person.type === type).map((person) => person.id)
    try {
      const result = await postJson<Result>(`/employer/projects/${project.id}/offers`, {
        applications: ids('application'),
        contacts: ids('contact'),
        answerBy,
        startsOn,
        moreThanOpen: tooMany && moreThanOpen,
      })
      props.onDone(result)
    } catch (failure) {
      const said = failure instanceof PostFailed ? (failure.shown ?? failure.message) : null
      setError(
        said && failure instanceof PostFailed && failure.status < 500
          ? said
          : 'It is not certain that the offers were sent. Reload the page to see who has one.'
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <Card className="sticky bottom-4 border-brand-100 shadow-md">
      <form onSubmit={submit} className="space-y-4">
        <h2 className="font-semibold break-words">
          Offer a place to {listNames(chosen.map((person) => person.name))}
        </h2>
        <div className="flex flex-wrap gap-4">
          <Field label="Answer by" name="answerBy">
            <TextInput
              name="answerBy"
              type="date"
              value={answerBy}
              onChange={(e) => setAnswerBy(e.target.value)}
              required
            />
          </Field>
          <Field label="Starts on" name="startsOn">
            <TextInput
              name="startsOn"
              type="date"
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
              required
            />
          </Field>
        </div>
        {tooMany ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={moreThanOpen}
              onChange={(e) => setMoreThanOpen(e.target.checked)}
            />
            <span>
              Ask more people than there are places: {chosen.length} for{' '}
              {free === 1 ? 'one place' : `${free} places`}. Whoever says yes too late goes on the
              waiting list. The offer says so.
            </span>
          </label>
        ) : null}
        {project.counts.waiting > 0 ? (
          <p className="text-sm text-amber-800">
            {project.counts.waiting === 1
              ? 'One person is on the waiting list'
              : `${project.counts.waiting} people are on the waiting list`}
            . These offers go past them.
          </p>
        ) : null}
        {error ? <Alert kind="error">{error}</Alert> : null}
        <Button disabled={sending || (tooMany && !moreThanOpen)}>
          {chosen.length === 1 ? 'Send the offer' : `Send ${chosen.length} offers`}
        </Button>
      </form>
    </Card>
  )
}

export default function ChoosePeople(props: Props) {
  const { project, stage, everybody, counts, people, meta } = props
  const [chosen, setChosen] = useState<string[]>([])
  const [result, setResult] = useState<Result | null>(null)
  const base = `/employer/projects/${project.id}/people`
  const href = (to: { stage?: string | null; everybody?: boolean; page?: number }) => {
    const next = { stage, everybody, page: 1, ...to }
    const params = new URLSearchParams()
    if (next.stage) params.set('stage', next.stage)
    if (next.everybody) params.set('show', 'everybody')
    if (next.page > 1) params.set('page', String(next.page))
    const query = params.toString()
    return query ? `${base}?${query}` : base
  }
  const isOpen = project.state === 'open'
  const free = isOpen ? people.filter((person) => !person.problem) : []
  const selected = free.filter((person) => chosen.includes(keyOf(person)))

  return (
    <AppLayout title={`Choose people: ${project.title}`} wide>
      <ChoiceHeader project={project} tab="people" />
      <div className="mb-4 max-w-3xl space-y-2 text-sm text-slate-600">
        <p>
          Everybody who applied to an advert of this project, and everybody from the talent pool who
          said yes to your company. Sorted by skills and years where the project asks for some; it
          is a help for reading and decides nothing.
        </p>
        {!isOpen ? <p>The project takes nobody at the moment.</p> : null}
      </div>

      <div aria-live="polite">{result ? <ResultNote result={result} /> : null}</div>

      <div className="mb-3 flex flex-wrap items-end justify-between gap-4 text-sm">
        <div className="flex flex-wrap gap-4">
          <Link
            href={href({ everybody: false })}
            aria-current={everybody ? undefined : 'page'}
            className={everybody ? 'text-slate-600 hover:underline' : 'font-medium text-brand-700'}
          >
            Can be offered a place ({counts.free})
          </Link>
          <Link
            href={href({ everybody: true })}
            aria-current={everybody ? 'page' : undefined}
            className={everybody ? 'font-medium text-brand-700' : 'text-slate-600 hover:underline'}
          >
            Everybody ({counts.everybody})
          </Link>
        </div>
        <label className="flex items-center gap-2">
          Stage
          <Select
            name="stage"
            className="w-48"
            value={stage ?? ''}
            onChange={(e) => router.get(href({ stage: e.target.value || null }))}
          >
            <option value="">All</option>
            {STAGES.map((key) => (
              <option key={key} value={key}>
                {STAGE_LABELS[key]}
              </option>
            ))}
            <option value="contact">From the talent pool</option>
          </Select>
        </label>
      </div>

      {people.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            Nobody here.{' '}
            {project.adverts === 0 ? (
              <>
                <Link
                  href={`/employer/projects/${project.id}/edit`}
                  className="text-brand-700 underline"
                >
                  Choose the adverts
                </Link>{' '}
                whose applicants belong to this project, or{' '}
                <Link
                  href={`/employer/projects/${project.id}/pool`}
                  className="text-brand-700 underline"
                >
                  look in the talent pool
                </Link>
                .
              </>
            ) : null}
          </p>
        </Card>
      ) : (
        <Card className="mb-6 p-0">
          {free.length > 1 ? (
            <label className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3 text-sm">
              <input
                type="checkbox"
                checked={selected.length === free.length}
                onChange={(e) => setChosen(e.target.checked ? free.map(keyOf) : [])}
              />
              All {free.length} on this page
            </label>
          ) : null}
          <ul className="divide-y divide-slate-100 text-sm">
            {people.map((person) => (
              <li key={keyOf(person)} className="flex items-start gap-3 px-5 py-4">
                <input
                  type="checkbox"
                  className="mt-1"
                  aria-label={`Choose ${person.name}`}
                  disabled={!isOpen || person.problem !== null}
                  checked={chosen.includes(keyOf(person))}
                  onChange={(e) =>
                    setChosen(
                      e.target.checked
                        ? [...chosen, keyOf(person)]
                        : chosen.filter((key) => key !== keyOf(person))
                    )
                  }
                />
                <div className="min-w-0 flex-1">
                  <Link href={person.page} className="font-medium break-words hover:underline">
                    {person.name}
                  </Link>
                  <span className="text-slate-600">
                    {' · '}
                    {person.application
                      ? `applied for ${person.application.jobTitle}`
                      : 'from the talent pool, said yes to you'}
                  </span>
                  <MatchLine match={person.match} />
                  <SameTime others={person.elsewhere} />
                  {person.problem ? (
                    <p className="text-slate-600">No offer: {person.problem}.</p>
                  ) : null}
                </div>
                {person.application ? (
                  <StatusBadge
                    status={person.application.status}
                    label={STAGE_LABELS[person.application.status]}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {selected.length > 0 ? (
        <OfferForm
          project={project}
          chosen={selected}
          onDone={(sent) => {
            setResult(sent)
            setChosen([])
            router.reload()
            window.scrollTo({ top: 0 })
          }}
        />
      ) : null}
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => href({ page })}
      />
    </AppLayout>
  )
}
