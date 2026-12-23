import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { ClientLine } from '~/components/house'
import Pagination from '~/components/pagination'
import { PlacesBar, ProjectStateBadge } from '~/components/project_places'
import { Card } from '~/components/ui'
import { formatPeriod, type Period, type PlaceCounts, type ProjectState } from '@domain/projects'

type Row = Period & {
  id: number
  title: string
  client: string | null
  state: ProjectState
  counts: PlaceCounts
}

type Props = { projects: Row[]; meta: { currentPage: number; lastPage: number } }

export default function Projects({ projects, meta }: Props) {
  return (
    <AppLayout title="Projects">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Projects</h1>
        <Link
          href="/employer/projects/new"
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          New project
        </Link>
      </div>
      {projects.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-700">
            A project is for when you need several people for the same thing at the same time. You
            set the number of places, choose applicants and people from the talent pool who said yes
            to you, and offer them a place. Whoever says yes takes one.
          </p>
        </Card>
      ) : (
        <ul className="space-y-4">
          {projects.map((project) => (
            <li key={project.id}>
              <Card className="space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-semibold break-words">
                      <Link href={`/employer/projects/${project.id}`} className="hover:underline">
                        {project.title}
                      </Link>
                    </h2>
                    <ClientLine client={project.client} />
                    <p className="text-sm text-slate-600">{formatPeriod(project)}</p>
                  </div>
                  <ProjectStateBadge state={project.state} />
                </div>
                <PlacesBar counts={project.counts} />
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => `/employer/projects?page=${page}`}
      />
    </AppLayout>
  )
}
