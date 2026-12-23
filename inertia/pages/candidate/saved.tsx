import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import JobCard, { type JobCardData } from '~/components/job_card'
import { OftenAskedCard, type OftenAskedSkills } from '~/components/asked_skills'
import { Button, Card } from '~/components/ui'

export default function SavedJobs(props: {
  jobs: Array<JobCardData & { isOpen: boolean }>
  often: OftenAskedSkills
}) {
  return (
    <AppLayout title="Saved jobs">
      <h1 className="mb-6 text-2xl font-semibold">Saved jobs</h1>
      {props.jobs.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            Nothing saved yet. Use "Save" on an advert to keep it here.{' '}
            <Link href="/jobs" className="text-brand-700 underline">
              Browse jobs
            </Link>
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          <OftenAskedCard often={props.often} />
          {props.jobs.map((job) => (
            <div key={job.id} className={job.isOpen ? '' : 'opacity-60'}>
              <JobCard job={job} />
              <div className="mt-1 flex justify-end gap-4 text-sm">
                {job.isOpen ? null : <span className="text-slate-500">Closed</span>}
                <Button
                  type="button"
                  variant="link"
                  onClick={() => router.delete(`${job.path}/save`, { preserveScroll: true })}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </AppLayout>
  )
}
