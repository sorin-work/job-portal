import { Link } from '@inertiajs/react'
import { PlacesBar } from '~/components/project_places'
import { cx } from '~/components/ui'
import { formatPeriod, type Period, type PlaceCounts, type ProjectState } from '@domain/projects'

export type ProjectSummary = Period & {
  id: number
  title: string
  state: ProjectState
  hasSkills: boolean
  adverts: number
  counts: PlaceCounts
}

/** The top of both pages on which a team looks for people. */
export default function ChoiceHeader(props: { project: ProjectSummary; tab: 'people' | 'pool' }) {
  const { project } = props
  const base = `/employer/projects/${project.id}`
  const tabs = [
    ['people', 'People you know'],
    ['pool', 'Talent pool'],
  ] as const
  return (
    <>
      <Link href={base} className="text-sm break-words text-brand-700 hover:underline">
        {project.title}
      </Link>
      <h1 className="text-2xl font-semibold">Choose people</h1>
      <p className="mb-4 text-slate-600">{formatPeriod(project)}</p>
      <div className="mb-6 max-w-3xl">
        <PlacesBar counts={project.counts} />
      </div>
      <nav
        aria-label="Where to look"
        className="mb-4 flex flex-wrap gap-4 border-b border-slate-200 text-sm"
      >
        {tabs.map(([tab, label]) => (
          <Link
            key={tab}
            href={`${base}/${tab}`}
            aria-current={props.tab === tab ? 'page' : undefined}
            className={cx(
              '-mb-px border-b-2 px-1 pb-2',
              props.tab === tab
                ? 'border-brand-600 font-medium text-brand-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      {!project.hasSkills ? (
        <p className="mb-4 max-w-3xl text-sm text-slate-600">
          The project asks for no skills, so there is nothing to compare people with.{' '}
          <Link href={`${base}/edit`} className="text-brand-700 underline">
            Add the skills it needs
          </Link>
        </p>
      ) : null}
    </>
  )
}
