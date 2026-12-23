import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { MatchLine } from '~/components/match_summary'
import { ByMeaning } from '~/components/meaning'
import Pagination from '~/components/pagination'
import StatusBadge from '~/components/status_badge'
import { TalentFacts, TalentSkills } from '~/components/talent_profile'
import { Card, cx } from '~/components/ui'
import { COMPANY_CONTACT_LABELS, type ContactStatus } from '@domain/contact_requests'
import type { Match } from '@domain/matching'
import { STAGE_LABELS } from '@domain/pipeline'
import type { ShortlistPart } from '@domain/shortlist'
import type { TalentCard } from '@domain/talent'

type Applicant = {
  type: 'applicant'
  id: number
  name: string
  status: keyof typeof STAGE_LABELS
  createdAt: string
  match: Match
}
type PoolPerson = {
  type: 'pool'
  candidate: TalentCard
  asked: ContactStatus | null
  match: Match
  byMeaning?: true
}

type Props = {
  job: { id: number; title: string; status: string; hasSkills: boolean }
  part: ShortlistPart
  isOpen: boolean
  counts: { applicants: number; pool: number }
  poolIsCut: boolean
  unknown: number
  byMeaning: number
  rows: Array<Applicant | PoolPerson>
  meta: { currentPage: number; lastPage: number }
}

const tag = 'shrink-0 rounded px-2 py-0.5 text-xs font-medium'

function ApplicantRow({ row }: { row: Applicant }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="font-medium break-words">
          <Link href={`/employer/applications/${row.id}`} className="hover:underline">
            {row.name}
          </Link>
        </h2>
        {row.match.known ? (
          <MatchLine match={row.match} />
        ) : (
          <p className="text-sm text-slate-600">
            Not enough information to compare, which says nothing against them.
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className={cx(tag, 'bg-brand-50 text-brand-800')}>Applicant</span>
        <StatusBadge status={row.status} label={STAGE_LABELS[row.status]} />
      </div>
    </div>
  )
}

function PoolRow({ row, jobId }: { row: PoolPerson; jobId: number }) {
  const { candidate, asked } = row
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-72 space-y-1">
        <h2 className="font-medium break-words">
          <Link href={`/employer/talent/${candidate.id}?job=${jobId}`} className="hover:underline">
            {candidate.headline ?? 'No headline'}
          </Link>
        </h2>
        <TalentFacts candidate={candidate} />
        {row.byMeaning ? (
          <ByMeaning>their work is close to what the advert describes.</ByMeaning>
        ) : null}
        <MatchLine match={row.match} />
        <TalentSkills skills={candidate.skills} more={candidate.moreSkills} />
      </div>
      <div className="flex items-center gap-2">
        <span className={cx(tag, 'bg-slate-100 text-slate-700')}>Talent pool</span>
        {asked ? <StatusBadge status={asked} label={COMPANY_CONTACT_LABELS[asked]} /> : null}
      </div>
    </div>
  )
}

export default function Shortlist(props: Props) {
  const { job, counts, rows, meta } = props
  const base = `/employer/jobs/${job.id}/shortlist`
  const href = (part: ShortlistPart, page = 1) => {
    const params = new URLSearchParams()
    if (part !== 'everyone') params.set('show', part)
    if (page > 1) params.set('page', String(page))
    const query = params.toString()
    return query ? `${base}?${query}` : base
  }
  const tabs: Array<[ShortlistPart, string, number]> = [
    ['everyone', 'Everyone', counts.applicants + counts.pool + props.byMeaning],
    ['applicants', 'Applicants', counts.applicants],
    ['pool', 'Talent pool', counts.pool + props.byMeaning],
  ]

  return (
    <AppLayout title={`Shortlist: ${job.title}`} wide>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">Shortlist</h1>
      <div className="mb-6 max-w-3xl space-y-2 text-sm text-slate-600">
        <p>
          Applicants who are still in the running, and people from the talent pool with a skill the
          advert asks for, sorted by skills and years. It is a help for reading and decides nothing.
          Of people from the pool only full years are known, so they can be a few points too low.
        </p>
        <p>
          People from the pool have no name until they say yes. One of them may be among your
          applicants as well; you learn that only from them.
        </p>
        {props.byMeaning && props.part !== 'applicants' ? (
          <p>
            At the end {props.byMeaning === 1 ? 'is one person' : `are ${props.byMeaning} people`}{' '}
            from the pool whose work sounds like the advert in other words. An AI model compared the
            texts. They are not placed among the others, because not everybody agrees to that.
          </p>
        ) : null}
        {!props.isOpen ? (
          <p>The advert is not open, so nobody from the talent pool can be invited to it.</p>
        ) : null}
        {!job.hasSkills ? (
          <p>
            The advert has no tags, so there is nothing to compare with.{' '}
            <Link href={`/employer/jobs/${job.id}/edit`} className="text-brand-700 underline">
              Add the skills it asks for
            </Link>
          </p>
        ) : null}
        {props.poolIsCut ? (
          <p>
            Only the {counts.pool} people who share the most skills are here. The{' '}
            <Link href="/employer/talent" className="text-brand-700 underline">
              talent pool
            </Link>{' '}
            may have more.
          </p>
        ) : null}
      </div>

      <nav
        aria-label="Who is shown"
        className="mb-4 flex flex-wrap gap-4 border-b border-slate-200 text-sm"
      >
        {tabs.map(([part, label, count]) => (
          <Link
            key={part}
            href={href(part)}
            aria-current={props.part === part ? 'page' : undefined}
            className={cx(
              '-mb-px border-b-2 px-1 pb-2',
              props.part === part
                ? 'border-brand-600 font-medium text-brand-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            )}
          >
            {label} ({count})
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">Nobody here yet.</p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {rows.map((row) => (
              <li
                key={row.type === 'pool' ? row.candidate.id : row.id}
                className="px-5 py-4 text-sm"
              >
                {row.type === 'pool' ? (
                  <PoolRow row={row} jobId={job.id} />
                ) : (
                  <ApplicantRow row={row} />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => href(props.part, page)}
      />
    </AppLayout>
  )
}
