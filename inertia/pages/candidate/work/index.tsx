import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Card } from '~/components/ui'
import {
  EngagementBadge,
  Terms,
  WeekList,
  type EngagementTerms,
  type WeekSummary,
} from '~/components/work'
import WorkTabs from '~/components/work_nav'
import { companyWithClient } from '@domain/house'

type Engagement = EngagementTerms & {
  company: string
  client: string | null
  weeks: WeekSummary[]
}

export default function Work({ engagements }: { engagements: Engagement[] }) {
  return (
    <AppLayout title="Work">
      <h1 className="mb-2 text-2xl font-semibold">Work</h1>
      <p className="mb-6 text-sm text-slate-600">
        The companies you work for by the hour. You enter your time yourself and submit it once a
        week; nothing here watches you work.
      </p>
      <WorkTabs side="contractor" />
      {engagements.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            Nobody has started an engagement with you. When a company hires you as a contractor and
            sets your rate here, you find it on this page and get an email.
          </p>
        </Card>
      ) : null}
      <div className="space-y-6">
        {engagements.map((engagement) => (
          <Card key={engagement.id}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="min-w-0 text-lg font-semibold break-words">
                <Link href={`/work/${engagement.id}`} className="hover:underline">
                  {engagement.title}
                </Link>
              </h2>
              <EngagementBadge state={engagement.state} />
            </div>
            <p className="mb-3 text-sm text-slate-600">
              {companyWithClient(engagement.company, engagement.client)}
            </p>
            <Terms engagement={engagement} />
            <div className="mt-4 border-t border-slate-100">
              <WeekList
                weeks={engagement.weeks}
                currency={engagement.currency}
                href={(week) => `/work/${engagement.id}/weeks/${week.monday}`}
                nothing="No time yet"
              />
            </div>
            <Link
              href={`/work/${engagement.id}`}
              className="text-sm font-medium text-brand-700 underline"
            >
              All weeks and details
            </Link>
          </Card>
        ))}
      </div>
    </AppLayout>
  )
}
