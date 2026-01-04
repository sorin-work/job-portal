import AppLayout from '~/layouts/app_layout'
import JobCard, { type JobCardData } from '~/components/job_card'
import Pagination from '~/components/pagination'

type Props = {
  jobs: JobCardData[]
  meta: { total: number; currentPage: number; lastPage: number }
}

export default function JobsIndex(props: Props) {
  return (
    <AppLayout title="Jobs">
      <h1 className="text-2xl font-semibold">Jobs</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">{props.meta.total} open adverts</p>
      <div className="space-y-4">
        {props.jobs.map((job) => (
          <JobCard key={job.id} job={job} />
        ))}
      </div>
      <Pagination
        currentPage={props.meta.currentPage}
        lastPage={props.meta.lastPage}
        href={(page) => `/jobs?page=${page}`}
      />
    </AppLayout>
  )
}
