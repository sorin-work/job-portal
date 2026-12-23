import { Link } from '@inertiajs/react'
import StatusBadge from '~/components/status_badge'
import { Card, cx } from '~/components/ui'
import { formatCalendarDate } from '@domain/availability'
import {
  MY_PLACE_LABELS,
  PROJECT_STATE_LABELS,
  TEAM_PLACE_LABELS,
  formatPeriod,
  openPlaces,
  type Period,
  type PlaceCounts,
  type PlaceStatus,
  type ProjectState,
} from '@domain/projects'

/** Everything about places in projects that stands on more than one page. */

/** The colours of the badge that other pages use for the same meaning. */
const COLOURS: Record<PlaceStatus, string> = {
  offered: 'pending',
  placed: 'accepted',
  waiting: 'interview',
  declined: 'declined',
  ended: 'ended',
  left: 'ended',
  removed: 'ended',
}

export function PlaceBadge(props: { status: PlaceStatus; mine?: boolean }) {
  const labels = props.mine ? MY_PLACE_LABELS : TEAM_PLACE_LABELS
  return <StatusBadge status={COLOURS[props.status]} label={labels[props.status]} />
}

export function ProjectStateBadge({ state }: { state: ProjectState }) {
  return (
    <StatusBadge
      status={state === 'open' ? 'published' : 'expired'}
      label={PROJECT_STATE_LABELS[state]}
    />
  )
}

/** "38 of 40 places taken, 1 offered, 1 open, 3 waiting" with a bar. */
export function PlacesBar({ counts }: { counts: PlaceCounts }) {
  const { places, placed, offered, waiting } = counts
  const open = openPlaces(counts)
  // Offers beyond the open places do not fit into the bar; the words say them.
  const held = Math.min(offered, open)
  const width = (count: number) => ({ width: `${(count / places) * 100}%` })
  const facts = [
    `${placed} of ${places} taken`,
    `${offered} offered`,
    `${open} open`,
    `${waiting} waiting`,
  ]
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
        <span className="bg-green-600" style={width(placed)} />
        <span className="bg-amber-400" style={width(held)} />
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
        {facts.map((fact, index) => (
          <li key={fact} className="flex items-center gap-2">
            {index < 3 ? (
              <span
                aria-hidden="true"
                className={cx(
                  'h-2.5 w-2.5 rounded-full',
                  ['bg-green-600', 'bg-amber-400', 'bg-slate-300'][index]
                )}
              />
            ) : null}
            {fact}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Of our own projects at the same time. Not a ban: half a day each may be fine. */
export function SameTime({ others }: { others: Array<Period & { title: string }> }) {
  if (!others.length) return null
  return (
    <p className="text-sm break-words text-amber-800">
      At the same time in{' '}
      {others.map((other) => `${other.title} (${formatPeriod(other)})`).join(', ')}
    </p>
  )
}

export type MyPlace = Period & {
  id: number
  title: string
  company: string
  status: PlaceStatus
  answerBy: string | null
}

/** On the page with the candidate's applications. */
export function MyPlaces({ places }: { places: MyPlace[] }) {
  if (!places.length) return null
  return (
    <section className="mb-8" aria-labelledby="places">
      <h2 id="places" className="mb-3 text-lg font-semibold">
        Places in projects
      </h2>
      <Card className="p-0">
        <ul className="divide-y divide-slate-100">
          {places.map((place) => (
            <li
              key={place.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4"
            >
              <div className="min-w-0 flex-1 basis-72">
                <Link
                  href={`/project-places/${place.id}`}
                  className="font-medium break-words hover:underline"
                >
                  {place.title}
                </Link>
                <p className="text-sm break-words text-slate-600">
                  {place.company} · {formatPeriod(place)}
                </p>
                {place.status === 'offered' ? (
                  <Link
                    href={`/project-places/${place.id}`}
                    className="text-sm font-medium text-brand-700 underline"
                  >
                    Answer by {formatCalendarDate(place.answerBy!)}
                  </Link>
                ) : null}
              </div>
              <PlaceBadge status={place.status} mine />
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}

export type PlaceLink = { id: number; title: string; status: PlaceStatus } | null

/** On one application, for the candidate. */
export function PlaceNote({ place }: { place: PlaceLink }) {
  if (!place) return null
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Place in a project</h2>
      <p className="mb-3 text-sm break-words text-slate-600">{place.title}</p>
      <div className="flex flex-wrap items-center gap-3">
        <PlaceBadge status={place.status} mine />
        <Link
          href={`/project-places/${place.id}`}
          className="text-sm font-medium text-brand-700 underline"
        >
          Open
        </Link>
      </div>
    </Card>
  )
}

export type ApplicantProject = { id: number; title: string; status: PlaceStatus }

/** On one application, for the team. */
export function ApplicantProjects({ projects }: { projects: ApplicantProject[] }) {
  if (!projects.length) return null
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Projects</h2>
      <ul className="space-y-2 text-sm">
        {projects.map((project) => (
          <li key={project.id} className="flex flex-wrap items-center gap-2">
            <Link
              href={`/employer/projects/${project.id}`}
              className="break-words text-brand-700 underline"
            >
              {project.title}
            </Link>
            <PlaceBadge status={project.status} />
          </li>
        ))}
      </ul>
    </Card>
  )
}
