import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Card } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import { companyWithClient } from '@domain/house'
import { MyPlaces, type MyPlace } from '~/components/project_places'
import { VideoRequestLink } from '~/components/video_request_note'
import { TalkLink } from '~/components/talk_card'
import { STAGE_LABELS } from '@domain/pipeline'

type Row = {
  id: number
  status: keyof typeof STAGE_LABELS
  createdAt: string
  interviewId: number | null
  videoRequestId: number | null
  talk: { id: number; booked: boolean } | null
  job: { title: string; path: string; company: string; client: string | null; isOpen: boolean }
}

export default function MyApplications(props: { applications: Row[]; places: MyPlace[] }) {
  return (
    <AppLayout title="Your applications">
      <h1 className="mb-6 text-2xl font-semibold">Your applications</h1>
      <MyPlaces places={props.places} />
      {props.applications.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            Nothing yet.{' '}
            <Link href="/jobs" className="text-brand-700 underline">
              Find a job
            </Link>{' '}
            to apply for.
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {props.applications.map((application) => (
              <li key={application.id} className="flex items-center justify-between px-5 py-4">
                <div>
                  <Link
                    href={`/applications/${application.id}`}
                    className="font-medium hover:underline"
                  >
                    {application.job.title}
                  </Link>
                  <p className="text-sm text-slate-600">
                    {companyWithClient(application.job.company, application.job.client)} · applied{' '}
                    {new Date(application.createdAt).toLocaleDateString()}
                  </p>
                  {application.interviewId ? (
                    <Link
                      href={`/interviews/${application.interviewId}`}
                      className="text-sm font-medium text-brand-700 underline"
                    >
                      A written interview is waiting for you
                    </Link>
                  ) : null}
                  <VideoRequestLink id={application.videoRequestId} />
                  <TalkLink talk={application.talk} />
                </div>
                <StatusBadge status={application.status} label={STAGE_LABELS[application.status]} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </AppLayout>
  )
}
