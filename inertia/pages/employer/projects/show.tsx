import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent, type ReactNode } from 'react'
import AppLayout from '~/layouts/app_layout'
import { ClientLine } from '~/components/house'
import { PlaceBadge, PlacesBar, ProjectStateBadge, SameTime } from '~/components/project_places'
import { WorkCheckCard, type WorkCheckSummary } from '~/components/work_checks'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import { calendarDate, formatCalendarDate } from '@domain/availability'
import type { JobSkill } from '@domain/matching'
import {
  NOT_A_CONTRACT,
  PROJECT_LIMITS,
  addDays,
  defaultStart,
  formatPeriod,
  listNames,
  openPlaces,
  unofferedPlaces,
  type Period,
  type PlaceCounts,
  type PlaceStatus,
  type ProjectState,
} from '@domain/projects'

type Person = {
  id: number
  name: string
  page: string | null
  status: PlaceStatus
  elsewhere: Array<Period & { title: string }>
}

type Props = {
  project: Period & {
    id: number
    title: string
    description: string
    client: string | null
    state: ProjectState
    skills: JobSkill[]
    adverts: Array<{ id: number; title: string; status: string }>
    canDelete: boolean
  }
  counts: PlaceCounts
  placed: Array<Person & { startsOn: string }>
  offered: Array<Person & { startsOn: string; answerBy: string; fromList: boolean }>
  waiting: Person[]
  others: Array<Person & { reason: string | null }>
  moves: Array<{
    id: number
    name: string
    from: number
    to: number
    reason: string | null
    by: string
    at: string
  }>
  deletedAccounts: number
  workCheck: WorkCheckSummary | null
}

function PersonName({ person }: { person: Person }) {
  return (
    <div className="min-w-0">
      {person.page ? (
        <Link href={person.page} className="font-medium break-words hover:underline">
          {person.name}
        </Link>
      ) : (
        <span className="font-medium break-words">{person.name}</span>
      )}
      <SameTime others={person.elsewhere} />
    </div>
  )
}

/** The open places, and who is next. Nobody is asked before somebody clicks. */
function NextOnList({ project, counts, waiting }: Props) {
  const free = Math.min(unofferedPlaces(counts), waiting.length)
  const latest = addDays(calendarDate(), PROJECT_LIMITS.answerDays)
  const answerBy = project.endsOn && project.endsOn < latest ? project.endsOn : latest
  const form = useForm({
    answerBy,
    startsOn: defaultStart(project, answerBy) ?? project.startsOn,
  })
  if (project.state !== 'open' || !waiting.length || !openPlaces(counts)) return null
  if (!free) {
    return (
      <p className="text-sm text-slate-600">
        Every open place is offered to somebody already. If one of them says no, you can offer it to
        the next on the waiting list here.
      </p>
    )
  }
  const next = waiting.slice(0, free)
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({ ...data, people: next.map((person) => person.id) }))
    form.post(`/employer/projects/${project.id}/next`, { preserveScroll: true })
  }

  return (
    <Card className="border-brand-100 bg-brand-50">
      <h2 className="mb-1 font-semibold">
        {free === 1 ? 'A place is open' : `${free} places are open`}
      </h2>
      <p className="mb-4 text-sm break-words text-slate-700">
        Next on the waiting list:{' '}
        {listNames(
          next.map((person) => person.name),
          5
        )}
        . Nobody is asked until you do it.
      </p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-4">
        <Field label="Answer by" name="answerBy" error={errors.answerBy}>
          <TextInput
            name="answerBy"
            type="date"
            value={form.data.answerBy}
            onChange={(e) => form.setData('answerBy', e.target.value)}
            required
          />
        </Field>
        <Field label="Starts on" name="startsOn" error={errors.startsOn}>
          <TextInput
            name="startsOn"
            type="date"
            value={form.data.startsOn}
            onChange={(e) => form.setData('startsOn', e.target.value)}
            required
          />
        </Field>
        <Button disabled={form.processing}>
          {free === 1 ? 'Offer the place' : `Offer ${free} places`}
        </Button>
      </form>
    </Card>
  )
}

function MoveForm(props: { projectId: number; person: Person; position: number; last: number }) {
  const [open, setOpen] = useState(false)
  const { projectId, person, position, last } = props
  const others = Array.from({ length: last }, (_, index) => index + 1).filter(
    (number) => number !== position
  )
  const form = useForm({ position: others[0], reason: '' })
  if (!others.length) return null
  if (!open) {
    return (
      <Button
        type="button"
        variant="link"
        aria-label={`Move ${person.name} on the waiting list`}
        onClick={() => setOpen(true)}
      >
        Move
      </Button>
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/projects/${projectId}/people/${person.id}/position`, {
      preserveScroll: true,
      onSuccess: () => setOpen(false),
    })
  }

  return (
    <form onSubmit={submit} className="flex w-full flex-wrap items-end gap-3">
      <Field label="To position" name={`position-${person.id}`}>
        <Select
          name={`position-${person.id}`}
          value={form.data.position}
          onChange={(e) => form.setData('position', Number(e.target.value))}
        >
          {others.map((number) => (
            <option key={number} value={number}>
              {number}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex-1 basis-60">
        <Field
          label="Why (only your team reads it)"
          name={`why-${person.id}`}
          error={form.errors.reason}
        >
          <TextInput
            name={`why-${person.id}`}
            maxLength={PROJECT_LIMITS.reason}
            value={form.data.reason}
            onChange={(e) => form.setData('reason', e.target.value)}
            required
          />
        </Field>
      </div>
      <Button disabled={form.processing || form.data.reason.trim().length < 3}>Move</Button>
      <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </form>
  )
}

function Section(props: { title: string; empty: string; count: number; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">
        {props.title} ({props.count})
      </h2>
      {props.count === 0 ? (
        <p className="text-sm text-slate-600">{props.empty}</p>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100 text-sm">{props.children}</ul>
        </Card>
      )}
    </section>
  )
}

function Actions({ project }: Props) {
  const url = `/employer/projects/${project.id}`
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`${url}/edit`} className="mr-2 text-sm text-brand-700 hover:underline">
        Edit
      </Link>
      <Button type="button" variant="secondary" onClick={() => router.post(`${url}/copy`)}>
        Copy
      </Button>
      {project.state === 'closed' ? (
        <Button type="button" variant="secondary" onClick={() => router.post(`${url}/reopen`)}>
          Open again
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            const question =
              'Close this project? Open offers and the waiting list end, and these people get an email. Whoever has a place keeps it.'
            if (confirm(question)) router.post(`${url}/close`)
          }}
        >
          Close
        </Button>
      )}
      {project.canDelete ? (
        <Button
          type="button"
          variant="danger"
          onClick={() => {
            if (confirm('Delete this project?')) router.delete(url)
          }}
        >
          Delete
        </Button>
      ) : null}
    </div>
  )
}

export default function ProjectPage(props: Props) {
  const { project, counts, placed, offered, waiting, others, moves } = props
  const [chosen, setChosen] = useState<number[]>([])
  const removal = useForm({ reason: '' })
  const inside = [...placed, ...offered, ...waiting]
  // Somebody may have left since the box was ticked.
  const selected = inside.filter((person) => chosen.includes(person.id))

  function takeOut(event: FormEvent) {
    event.preventDefault()
    const who = selected.length === 1 ? selected[0].name : `${selected.length} people`
    if (!confirm(`Take ${who} out of the project? They get an email and can read your reason.`)) {
      return
    }
    removal.transform((data) => ({ ...data, people: selected.map((person) => person.id) }))
    removal.post(`/employer/projects/${project.id}/take-out`, {
      preserveScroll: true,
      onSuccess: () => {
        setChosen([])
        removal.reset()
      },
    })
  }

  const tick = (person: Person) => (
    <input
      type="checkbox"
      className="mt-1"
      aria-label={`Choose ${person.name}`}
      checked={chosen.includes(person.id)}
      onChange={(e) =>
        setChosen(
          e.target.checked ? [...chosen, person.id] : chosen.filter((id) => id !== person.id)
        )
      }
    />
  )

  return (
    <AppLayout title={project.title} wide>
      <Link href="/employer/projects" className="text-sm text-brand-700 hover:underline">
        Projects
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold break-words">
            {project.title} <ProjectStateBadge state={project.state} />
          </h1>
          <ClientLine client={project.client} />
          <p className="text-slate-600">{formatPeriod(project)}</p>
        </div>
        <Actions {...props} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-8 lg:col-span-2">
          <Card className="space-y-4">
            <PlacesBar counts={counts} />
            {counts.offered > counts.places - counts.placed ? (
              <Alert kind="info">
                More people were asked than there are open places. A yes that comes too late goes on
                the waiting list.
              </Alert>
            ) : null}
            {project.state === 'open' ? (
              <Link
                href={`/employer/projects/${project.id}/people`}
                className="inline-block rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
              >
                Choose people
              </Link>
            ) : (
              <p className="text-sm text-slate-600">
                {project.state === 'closed'
                  ? 'The project is closed, so nobody can be offered a place.'
                  : 'The project is over, so nobody can be offered a place.'}
              </p>
            )}
          </Card>
          <NextOnList key={`${counts.placed}-${counts.offered}-${waiting.length}`} {...props} />

          <Section title="Has a place" count={placed.length} empty="Nobody has said yes yet.">
            {placed.map((person) => (
              <li key={person.id} className="flex items-start gap-3 px-5 py-3">
                {tick(person)}
                <PersonName person={person} />
                <span className="ml-auto text-right text-slate-600">
                  {person.startsOn <= calendarDate() ? 'Started' : 'Starts'} on{' '}
                  {formatCalendarDate(person.startsOn)}
                </span>
              </li>
            ))}
          </Section>

          <Section title="Offered" count={offered.length} empty="No offer waits for an answer.">
            {offered.map((person) => (
              <li key={person.id} className="flex items-start gap-3 px-5 py-3">
                {tick(person)}
                <PersonName person={person} />
                <span className="ml-auto text-right text-slate-600">
                  Answer by {formatCalendarDate(person.answerBy)}
                  <span className="block text-xs">
                    {person.fromList ? 'From the waiting list. ' : ''}Would start on{' '}
                    {formatCalendarDate(person.startsOn)}
                  </span>
                </span>
              </li>
            ))}
          </Section>

          <Section
            title="Waiting list"
            count={waiting.length}
            empty="Nobody is waiting. Whoever says yes when all places are taken comes here, in the order of the answers."
          >
            {waiting.map((person, index) => (
              <li key={person.id} className="flex flex-wrap items-start gap-3 px-5 py-3">
                {tick(person)}
                <span className="w-6 text-right text-slate-500">{index + 1}.</span>
                <PersonName person={person} />
                <span className="ml-auto" />
                <MoveForm
                  key={`${person.id}-${index}-${waiting.length}`}
                  projectId={project.id}
                  person={person}
                  position={index + 1}
                  last={waiting.length}
                />
              </li>
            ))}
          </Section>

          {selected.length > 0 ? (
            <Card>
              <form onSubmit={takeOut} className="space-y-3">
                <h2 className="font-semibold break-words">
                  Take out {listNames(selected.map((person) => person.name))}
                </h2>
                <Field
                  label="Reason"
                  name="reason"
                  error={removal.errors.reason}
                  hint="They read it on their page of the project."
                >
                  <TextInput
                    name="reason"
                    maxLength={PROJECT_LIMITS.reason}
                    value={removal.data.reason}
                    onChange={(e) => removal.setData('reason', e.target.value)}
                    required
                  />
                </Field>
                <Button variant="danger" disabled={removal.processing}>
                  Take out
                </Button>
              </form>
            </Card>
          ) : null}

          {moves.length > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-700">
                Changes to the order of the waiting list
              </summary>
              <ul className="mt-3 space-y-2">
                {moves.map((move) => (
                  <li key={move.id} className="break-words">
                    {move.name} from {move.from} to {move.to}: {move.reason}
                    <span className="block text-xs text-slate-500">
                      {move.by}, {new Date(move.at).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {others.length > 0 || props.deletedAccounts > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-700">
                Not in the project ({others.length + props.deletedAccounts})
              </summary>
              <ul className="mt-3 space-y-2">
                {others.map((person) => (
                  <li key={person.id} className="flex flex-wrap items-center gap-2">
                    <PersonName person={person} />
                    <PlaceBadge status={person.status} />
                    {person.reason ? (
                      <span className="break-words text-slate-600">{person.reason}</span>
                    ) : null}
                  </li>
                ))}
                {props.deletedAccounts > 0 ? (
                  <li className="text-slate-600">
                    {props.deletedAccounts === 1
                      ? 'One person with a place has deleted their account.'
                      : `${props.deletedAccounts} people with a place have deleted their accounts.`}
                  </li>
                ) : null}
              </ul>
            </details>
          ) : null}
        </div>

        <aside className="space-y-6">
          <WorkCheckCard projectId={project.id} check={props.workCheck} />
          <Card>
            <h2 className="mb-2 font-semibold">What people read</h2>
            <p className="text-sm break-words whitespace-pre-line text-slate-800">
              {project.description}
            </p>
          </Card>
          <Card>
            <h2 className="mb-2 font-semibold">Skills</h2>
            {project.skills.length === 0 ? (
              <p className="text-sm text-slate-600">None, so nobody is compared.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {project.skills.map((skill) => (
                  <li key={skill.slug} className="break-words">
                    {skill.name}
                    <span className="text-slate-600">
                      {skill.required ? ', required' : ''}
                      {skill.minYears
                        ? `, at least ${skill.minYears} ${skill.minYears === 1 ? 'year' : 'years'}`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <h2 className="mb-2 font-semibold">Adverts that feed it</h2>
            {project.adverts.length === 0 ? (
              <p className="text-sm text-slate-600">
                None. Only people from the talent pool who said yes to you can be offered a place.
              </p>
            ) : (
              <ul className="space-y-1 text-sm">
                {project.adverts.map((advert) => (
                  <li key={advert.id} className="break-words">
                    <Link
                      href={`/employer/jobs/${advert.id}/applicants`}
                      className="text-brand-700 underline"
                    >
                      {advert.title}
                    </Link>{' '}
                    <span className="text-slate-500">({advert.status})</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <p className="text-xs text-slate-500">{NOT_A_CONTRACT}</p>
        </aside>
      </div>
    </AppLayout>
  )
}
