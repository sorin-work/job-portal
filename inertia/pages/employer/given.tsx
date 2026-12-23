import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import Pagination from '~/components/pagination'
import StatusBadge from '~/components/status_badge'
import { whenOf } from '~/components/talk_card'
import { deviceZone } from '~/components/time_zone'
import { Card } from '~/components/ui'
import type { OwnTalk } from '~/pages/employer/applicants/conversation'

type Props = {
  company: string
  applicants: Array<{
    id: number
    name: string
    job: string
    status: string
    stage: string
    talk: OwnTalk | null
  }>
  meta: { currentPage: number; lastPage: number }
}

/** The start page of somebody who only talks to the applicants given to them. */
export default function GivenApplicants({ company, applicants, meta }: Props) {
  const zone = deviceZone()
  return (
    <AppLayout title="Your applicants" wide>
      <h1 className="text-2xl font-semibold">Your applicants</h1>
      <p className="mb-6 text-sm text-slate-600">
        The people at {company} you were asked to talk to. Your colleagues choose them.
      </p>
      <Card className="py-2">
        {applicants.length ? (
          <ul className="divide-y divide-slate-100">
            {applicants.map((applicant) => (
              <li
                key={applicant.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm"
              >
                <div className="min-w-0">
                  <Link
                    href={`/employer/applications/${applicant.id}`}
                    className="font-medium break-words text-brand-700 hover:underline"
                  >
                    {applicant.name}
                  </Link>
                  <p className="break-words text-slate-600">{applicant.job}</p>
                </div>
                <span className="flex flex-wrap items-center gap-3">
                  {applicant.talk?.state === 'booked' && applicant.talk.booked ? (
                    <span>Talk on {whenOf(applicant.talk.booked, zone)}</span>
                  ) : applicant.talk?.state === 'open' ? (
                    <span className="text-slate-600">Picks a time for the talk</span>
                  ) : null}
                  <StatusBadge status={applicant.status} label={applicant.stage} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 text-sm text-slate-600">
            Nobody yet. When a colleague gives you an applicant or chooses you for a talk, you find
            them here.
          </p>
        )}
      </Card>
      <Pagination {...meta} href={(page) => `/employer?page=${page}`} />
    </AppLayout>
  )
}
