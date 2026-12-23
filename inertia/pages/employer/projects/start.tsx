import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import Pagination from '~/components/pagination'
import { STEP_MARKS, StepMark, type StepLine, type Work } from '~/components/project_start'
import { ProjectStateBadge } from '~/components/project_places'
import { Alert, Button, Card, cx } from '~/components/ui'
import { formatCalendarDate } from '@domain/availability'
import type { ProjectState } from '@domain/projects'
import {
  START_FILTERS,
  STEP_KINDS,
  STEP_LIMITS,
  TEAM_STEP_LABELS,
  type StartFilter,
  type StepState,
} from '@domain/project_start'

type Step = StepLine & { testGone: boolean }

type Props = {
  project: { id: number; title: string; state: ProjectState }
  steps: Step[]
  filter: StartFilter
  counts: Record<StartFilter, number>
  people: Array<{
    id: number
    name: string
    startsOn: string
    states: StepState[]
    ready: boolean
    work: Work
  }>
  signed: number
  meta: { currentPage: number; lastPage: number }
}

const NOBODY: Record<StartFilter, string> = {
  all: 'Nobody has a place yet.',
  waiting: 'Nobody waits for you.',
  open: 'Nobody has anything left to do.',
  ready: 'Nobody is ready yet.',
}

/** The last column. An engagement is started by a person, on the page for it. */
function WorkCell({ person }: { person: Props['people'][number] }) {
  const { work, name } = person
  const link = 'text-brand-700 underline'
  switch (work.type) {
    case 'started':
      return (
        <Link href={`/employer/work/${work.id}`} className={link}>
          Works from {formatCalendarDate(work.startsOn)}
        </Link>
      )
    case 'start':
      return (
        <Link
          href={`/employer/work/new?application=${work.id}`}
          className={link}
          aria-label={`Start the work of ${name}`}
        >
          Start the work
        </Link>
      )
    case 'not_hired':
      return (
        <Link href={`/employer/applications/${work.id}`} className={link}>
          Not hired yet
        </Link>
      )
    case 'no_application':
      return <span className="text-slate-500">No application</span>
  }
}

function People({ project, steps, filter, counts, people, meta }: Props) {
  const url = `/employer/projects/${project.id}/start`
  const used = new Set(people.flatMap((person) => person.states))
  return (
    <section aria-labelledby="people">
      <h2 id="people" className="mb-3 text-lg font-semibold">
        Who is where
      </h2>
      <nav aria-label="Which people" className="mb-3 flex flex-wrap gap-2 text-sm">
        {(Object.keys(START_FILTERS) as StartFilter[]).map((one) => (
          <Link
            key={one}
            href={one === 'all' ? url : `${url}?show=${one}`}
            preserveScroll
            aria-current={one === filter ? 'page' : undefined}
            className={cx(
              'rounded-full border px-3 py-1',
              one === filter
                ? 'border-brand-600 bg-brand-50 font-medium text-brand-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            {START_FILTERS[one]} ({counts[one]})
          </Link>
        ))}
      </nav>
      {people.length === 0 ? (
        <p className="text-sm text-slate-600">{NOBODY[filter]}</p>
      ) : (
        <Card className="overflow-x-auto p-0!">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Name
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  First day
                </th>
                {steps.map((step, index) => (
                  <th
                    key={step.id}
                    scope="col"
                    title={step.title}
                    className="w-8 px-1 py-2 text-center font-medium"
                  >
                    <span aria-hidden="true">{index + 1}</span>
                    <span className="sr-only">{step.title}</span>
                  </th>
                ))}
                <th scope="col" className="px-2 py-2 font-medium">
                  Ready
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Work
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {people.map((person) => (
                <tr key={person.id}>
                  <th scope="row" className="max-w-56 px-4 py-2 font-medium break-words">
                    <Link href={`${url}/people/${person.id}`} className="hover:underline">
                      {person.name}
                    </Link>
                  </th>
                  <td className="px-2 py-2 whitespace-nowrap text-slate-600">
                    {formatCalendarDate(person.startsOn)}
                  </td>
                  {person.states.map((state, index) => (
                    <td key={steps[index].id} className="px-1 py-2 text-center">
                      <StepMark state={state} step={steps[index].title} />
                    </td>
                  ))}
                  <td className="px-2 py-2 whitespace-nowrap">
                    {person.ready ? (
                      <span className="font-medium text-green-700">Ready</span>
                    ) : (
                      <span className="text-slate-600">Not yet</span>
                    )}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <WorkCell person={person} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {people.length ? (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
          <li>The numbers are the steps in the list below.</li>
          {(Object.keys(STEP_MARKS) as StepState[])
            .filter((state) => used.has(state))
            .map((state) => (
              <li key={state}>
                <span aria-hidden="true" className={STEP_MARKS[state].className}>
                  {STEP_MARKS[state].sign}
                </span>{' '}
                {TEAM_STEP_LABELS[state]}
              </li>
            ))}
        </ul>
      ) : null}
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => `${url}?show=${filter}&page=${page}`}
      />
    </section>
  )
}

function Steps({ project, steps }: Props) {
  const [busy, setBusy] = useState(false)
  const url = `/employer/projects/${project.id}/start/steps`
  const open = project.state !== 'over'
  const options = {
    preserveScroll: true,
    onStart: () => setBusy(true),
    onFinish: () => setBusy(false),
  }
  const about = (step: Step) => {
    if (step.kind === 'test') return `${STEP_KINDS.test}: ${step.test}`
    if (step.kind !== 'todo') return STEP_KINDS[step.kind]
    return step.tickedBy === 'company' ? 'You do it and tick it' : 'They do it and tick it'
  }
  const remove = (step: Step) => {
    const stays =
      step.kind === 'sign'
        ? ' What was signed stays.'
        : step.kind === 'document'
          ? ' The documents handed in for it are deleted.'
          : ''
    if (confirm(`Take "${step.title}" off the list of everybody?${stays}`)) {
      router.delete(`${url}/${step.id}`, options)
    }
  }
  return (
    <section aria-labelledby="steps">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="steps" className="text-lg font-semibold">
          The list
        </h2>
        {open && steps.length < STEP_LIMITS.steps ? (
          <Link
            href={`${url}/new`}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            Add a step
          </Link>
        ) : null}
      </div>
      {steps.length === 0 ? (
        <p className="text-sm text-slate-600">
          Nothing is asked for yet. Add what everybody with a place reads, signs, passes or hands in
          before the first day. They see it on their page of the project.
        </p>
      ) : (
        <Card className="p-0!">
          <ol className="divide-y divide-slate-100 text-sm">
            {steps.map((step, index) => (
              <li key={step.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-5 py-3">
                <span className="w-5 text-right text-slate-500">{index + 1}.</span>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium break-words">{step.title}</p>
                  <p className="break-words text-slate-600">{about(step)}</p>
                  {step.testGone ? (
                    <p className="text-amber-800">
                      Nobody can take this test at the moment. Whoever has not passed it stays not
                      ready until you take it off the list or say that they do not need it.
                    </p>
                  ) : null}
                </div>
                {open ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="link"
                      className="px-0!"
                      aria-label={`Move up: ${step.title}`}
                      disabled={busy || index === 0}
                      onClick={() =>
                        router.post(`${url}/${step.id}/move`, { direction: 'up' }, options)
                      }
                    >
                      Up
                    </Button>
                    <Button
                      type="button"
                      variant="link"
                      className="px-0!"
                      aria-label={`Move down: ${step.title}`}
                      disabled={busy || index === steps.length - 1}
                      onClick={() =>
                        router.post(`${url}/${step.id}/move`, { direction: 'down' }, options)
                      }
                    >
                      Down
                    </Button>
                    <Link
                      href={`${url}/${step.id}/edit`}
                      aria-label={`Edit: ${step.title}`}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      Edit
                    </Link>
                    <Button
                      type="button"
                      variant="link"
                      className="px-0! text-red-700!"
                      aria-label={`Take off the list: ${step.title}`}
                      disabled={busy}
                      onClick={() => remove(step)}
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </section>
  )
}

export default function ProjectStart(props: Props) {
  const { project, steps, counts, signed } = props
  const base = `/employer/projects/${project.id}`
  return (
    <AppLayout title={`Before the start: ${project.title}`} wide>
      <Link href={base} className="text-sm break-words text-brand-700 hover:underline">
        {project.title}
      </Link>
      <h1 className="mb-1 text-2xl font-semibold">
        Before the start <ProjectStateBadge state={project.state} />
      </h1>
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        {steps.length && counts.all ? `${counts.ready} of ${counts.all} ready. ` : ''}
        Whoever has done everything is ready. That starts nothing: you start the work of each person
        yourself, and can do so before they are ready.
      </p>
      {project.state === 'over' ? (
        <div className="mb-6">
          <Alert kind="info">
            The project is over. Nothing can be done on the list any more, and the documents that
            were handed in are deleted.
          </Alert>
        </div>
      ) : null}
      <div className="space-y-8">
        {steps.length ? <People {...props} /> : null}
        <Steps {...props} />
        {signed ? (
          <p className="text-sm">
            <Link href={`${base}/start/agreements`} className="text-brand-700 underline">
              Everything signed for this project ({signed})
            </Link>
          </p>
        ) : null}
      </div>
    </AppLayout>
  )
}
