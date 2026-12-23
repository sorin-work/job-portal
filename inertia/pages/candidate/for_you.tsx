import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import JobCard, { type JobCardData } from '~/components/job_card'
import { MatchLine } from '~/components/match_summary'
import { ByMeaning, MeaningChoice, type MeaningChoiceData } from '~/components/meaning'
import { Card } from '~/components/ui'
import type { Match } from '@domain/matching'

type Props = {
  hasSkills: boolean
  /** `byMeaning`: asks for none of the skills, but means the same work. */
  jobs: Array<JobCardData & { match: Match; byMeaning?: true }>
  meaning: MeaningChoiceData
}

const link = 'text-brand-700 underline'

export default function JobsForYou({ hasSkills, jobs, meaning }: Props) {
  const some = jobs.some((job) => job.byMeaning)
  return (
    <AppLayout title="Jobs for you">
      <h1 className="mb-2 text-2xl font-semibold">Jobs for you</h1>
      {!hasSkills && !jobs.length ? (
        <Card>
          <h2 className="mb-2 font-semibold">Add your skills first</h2>
          <p className="text-sm text-slate-700">
            This page compares open adverts with the skills on your profile, and yours has none yet.
            Three or four are enough to start, and years make the comparison better.
          </p>
          <p className="mt-4 flex flex-wrap gap-4 text-sm">
            <Link href="/profile" className={link}>
              Add skills to your profile
            </Link>
            <Link href="/jobs" className={link}>
              Browse all jobs
            </Link>
          </p>
        </Card>
      ) : jobs.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-700">
            No open advert asks for one of your skills right now, or you applied to all that do.{' '}
            <Link href="/jobs" className={link}>
              Search all jobs
            </Link>{' '}
            and save the search as an alert to hear about new ones.
          </p>
        </Card>
      ) : (
        <>
          <p className="mb-6 text-sm text-slate-600">
            Open adverts that ask for your skills{some ? ' or describe work like yours' : ''}, the
            best fit first. Worked out from{' '}
            <Link href="/profile" className={link}>
              your profile
            </Link>
            , and only you see it. Adverts you applied to are not here.
            {meaning.offered && meaning.agreed
              ? ' How close an advert is in meaning counts for the order, but not for the score.'
              : ''}
          </p>
          <div className="space-y-4">
            {jobs.map(({ match, byMeaning, ...job }) => (
              <JobCard key={job.id} job={job}>
                {byMeaning ? (
                  <ByMeaning>
                    it asks for none of your skills by name, but describes work close to yours.
                  </ByMeaning>
                ) : null}
                <MatchLine match={match} reader="candidate" />
              </JobCard>
            ))}
          </div>
        </>
      )}
      <MeaningChoice choice={meaning} />
    </AppLayout>
  )
}
