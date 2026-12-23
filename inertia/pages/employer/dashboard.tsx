import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { ReferralsToDo } from '~/components/referrals'
import { Card } from '~/components/ui'
import { HiringLink } from '~/components/hiring_charts'
import { useMay } from '~/lib/use_may'
import { STAGE_LABELS, STAGES } from '@domain/pipeline'

type Props = {
  company: { id: number; name: string; slug: string }
  counts: {
    jobs: Record<string, number>
    stages: Record<string, number>
    applicationsLastWeek: number
    expiringSoon: number
    hidden: number
    topJobs: Array<{ id: number; title: string; applicants: number; newApplicants: number }>
  }
  referrals: { toConfirm: number; toPay: number } | null
}

function Stat(props: { label: string; value: number; href?: string }) {
  const body = (
    <>
      <span className="block text-3xl font-semibold">{props.value}</span>
      <span className="text-sm text-slate-600">{props.label}</span>
    </>
  )
  return (
    <Card className="p-4">
      {props.href ? (
        <Link href={props.href} className="block hover:text-brand-700">
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  )
}

export default function Dashboard({ company, counts, referrals }: Props) {
  const may = useMay()
  return (
    <AppLayout title="Employer dashboard" wide>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{company.name}</h1>
        {may('adverts.create') ? (
          <Link
            href="/employer/jobs/new"
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            New advert
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat
          label="Published adverts"
          value={counts.jobs.published ?? 0}
          href="/employer/jobs?status=published"
        />
        <Stat label="Drafts" value={counts.jobs.draft ?? 0} href="/employer/jobs?status=draft" />
        <Stat label="Applications in the last 7 days" value={counts.applicationsLastWeek} />
        <Stat label="Adverts ending within 7 days" value={counts.expiringSoon} />
      </div>

      {counts.hidden > 0 ? (
        <p className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-900">
          {counts.hidden === 1 ? 'One advert was' : `${counts.hidden} adverts were`} hidden by a
          moderator. The owners got an email with the reason.
        </p>
      ) : null}

      <ReferralsToDo referrals={referrals} />

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Applicants by stage</h2>
          <ul className="space-y-1 text-sm">
            {[...STAGES, 'withdrawn' as const].map((stage) => (
              <li key={stage} className="flex justify-between">
                <span>{STAGE_LABELS[stage]}</span>
                <span className="font-medium">{counts.stages[stage] ?? 0}</span>
              </li>
            ))}
          </ul>
          <HiringLink />
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">Busiest open adverts</h2>
          {counts.topJobs.length === 0 ? (
            <p className="text-sm text-slate-600">No published adverts.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {counts.topJobs.map((job) => (
                <li key={job.id} className="flex justify-between gap-4">
                  <Link href={`/employer/jobs/${job.id}/applicants`} className="hover:underline">
                    {job.title}
                  </Link>
                  <span className="whitespace-nowrap text-slate-600">
                    {job.applicants} applicants
                    {job.newApplicants ? `, ${job.newApplicants} new` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
