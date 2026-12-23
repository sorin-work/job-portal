import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { MatchLine } from '~/components/match_summary'
import Pagination from '~/components/pagination'
import ChoiceHeader, { type ProjectSummary } from '~/components/project_choice'
import StatusBadge from '~/components/status_badge'
import { TalentFacts, TalentSkills } from '~/components/talent_profile'
import { Card } from '~/components/ui'
import { COMPANY_CONTACT_LABELS, type ContactStatus } from '@domain/contact_requests'
import type { Match } from '@domain/matching'
import type { TalentCard } from '@domain/talent'

type Props = {
  project: ProjectSummary
  /** Null without an open advert. */
  pool: {
    total: number
    isCut: boolean
    advertId: number
    people: Array<{ candidate: TalentCard; asked: ContactStatus | null; match: Match }>
    meta: { currentPage: number; lastPage: number }
  } | null
}

export default function ProjectPool({ project, pool }: Props) {
  return (
    <AppLayout title={`Talent pool: ${project.title}`} wide>
      <ChoiceHeader project={project} tab="pool" />
      {!pool ? (
        <Card>
          <p className="text-sm text-slate-700">
            The talent pool is for companies with an open advert, because every request is about
            one.{' '}
            <Link href="/employer/jobs" className="text-brand-700 underline">
              Go to your adverts
            </Link>
          </p>
        </Card>
      ) : (
        <>
          <div className="mb-4 max-w-3xl space-y-2 text-sm text-slate-600">
            <p>
              People with a skill the project needs, best match first. They have no name, and you
              cannot offer them a place yet: open a profile and ask them to talk or to apply. After
              a yes they are among the people you know.
            </p>
            <p>
              One of them may be among your applicants as well. You learn that only from them.
              {pool.isCut ? ` Only the ${pool.total} who share the most skills are here.` : ''}
            </p>
          </div>
          {pool.people.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-600">Nobody with these skills is in the pool.</p>
            </Card>
          ) : (
            <Card className="p-0">
              <ul className="divide-y divide-slate-100">
                {pool.people.map(({ candidate, asked, match }) => (
                  <li
                    key={candidate.id}
                    className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 py-4 text-sm"
                  >
                    <div className="min-w-0 flex-1 basis-72 space-y-1">
                      <h2 className="font-medium break-words">
                        <Link
                          href={`/employer/talent/${candidate.id}?job=${pool.advertId}`}
                          className="hover:underline"
                        >
                          {candidate.headline ?? 'No headline'}
                        </Link>
                      </h2>
                      <TalentFacts candidate={candidate} />
                      <MatchLine match={match} />
                      <TalentSkills skills={candidate.skills} more={candidate.moreSkills} />
                    </div>
                    {asked ? (
                      <StatusBadge status={asked} label={COMPANY_CONTACT_LABELS[asked]} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Pagination
            currentPage={pool.meta.currentPage}
            lastPage={pool.meta.lastPage}
            href={(page) => `/employer/projects/${project.id}/pool?page=${page}`}
          />
        </>
      )}
    </AppLayout>
  )
}
