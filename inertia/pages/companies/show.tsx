import AppLayout from '~/layouts/app_layout'
import JobCard, { type JobCardData } from '~/components/job_card'
import { HouseMark } from '~/components/house'
import { Card } from '~/components/ui'
import { CompanyAiLink } from '~/components/what_ai_does'

type Props = {
  company: {
    name: string
    slug: string
    isHouse: boolean
    website: string | null
    location: string | null
    about: string | null
  }
  jobs: JobCardData[]
}

export default function CompanyShow({ company, jobs }: Props) {
  return (
    <AppLayout title={company.name}>
      <h1 className="text-3xl font-semibold">
        {company.name}
        <HouseMark company={company} />
      </h1>
      {company.location ? <p className="mt-1 text-slate-600">{company.location}</p> : null}
      {company.website ? (
        <a
          href={company.website}
          rel="nofollow noopener"
          target="_blank"
          className="mt-1 inline-block text-sm text-brand-700 hover:underline"
        >
          {company.website}
        </a>
      ) : null}
      {company.about ? (
        <p className="mt-4 whitespace-pre-line text-slate-800">{company.about}</p>
      ) : null}

      <h2 className="mt-8 mb-4 text-xl font-semibold">Open adverts</h2>
      {jobs.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">{company.name} has no open adverts right now.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      )}
      <CompanyAiLink slug={company.slug} />
    </AppLayout>
  )
}
