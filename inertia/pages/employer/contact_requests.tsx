import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { ContactLabels, type LabelBoxData } from '~/components/labels'
import Pagination from '~/components/pagination'
import StatusBadge from '~/components/status_badge'
import { Card } from '~/components/ui'
import {
  COMPANY_CONTACT_LABELS,
  REQUEST_KIND_LABELS,
  type ContactStatus,
  type RequestKind,
} from '@domain/contact_requests'

type Row = {
  id: number
  kind: RequestKind
  status: ContactStatus
  applicationId: number | null
  createdAt: string
  message: string
  job: { id: number; title: string }
  profile: { id: string; headline: string | null } | null
  shared: {
    name: string
    email: string
    phone: string | null
    cv: { name: string; url: string } | null
  } | null
}

type Props = {
  requests: Row[]
  /** By request, for contacts who can have labels. */
  labels: Record<number, LabelBoxData>
  meta: { currentPage: number; lastPage: number }
}

function Shared({ shared }: { shared: NonNullable<Row['shared']> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <li>
        <a href={`mailto:${shared.email}`} className="text-brand-700 underline">
          {shared.email}
        </a>
      </li>
      {shared.phone ? <li>{shared.phone}</li> : null}
      {shared.cv ? (
        <li>
          <a href={shared.cv.url} className="text-brand-700 underline">
            {shared.cv.name}
          </a>
        </li>
      ) : null}
    </ul>
  )
}

export default function ContactRequests({ requests, labels, meta }: Props) {
  return (
    <AppLayout title="Contact requests">
      <Link href="/employer/talent" className="text-sm text-brand-700 hover:underline">
        Talent pool
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">Contact requests</h1>
      {requests.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">Your company has not asked anybody yet.</p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {requests.map((request) => (
              <li key={request.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium break-words">
                      {request.shared?.name ??
                        (request.profile ? (
                          <Link
                            href={`/employer/talent/${request.profile.id}`}
                            className="hover:underline"
                          >
                            {request.profile.headline ?? 'No headline'}
                          </Link>
                        ) : (
                          'Somebody who is not in the pool any more'
                        ))}
                    </p>
                    <p className="text-sm break-words text-slate-600">
                      {request.job.title} · {REQUEST_KIND_LABELS[request.kind]}{' '}
                      {new Date(request.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <StatusBadge
                    status={request.status}
                    label={COMPANY_CONTACT_LABELS[request.status]}
                  />
                </div>
                {request.shared ? <Shared shared={request.shared} /> : null}
                {request.applicationId ? (
                  <Link
                    href={`/employer/applications/${request.applicationId}`}
                    className="text-sm text-brand-700 underline"
                  >
                    Open the application
                  </Link>
                ) : null}
                <ContactLabels requestId={request.id} box={labels[request.id]} />
                <details className="text-sm">
                  <summary className="cursor-pointer text-slate-600">Your message</summary>
                  <p className="mt-1 break-words whitespace-pre-line text-slate-800">
                    {request.message}
                  </p>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => `/employer/contact-requests?page=${page}`}
      />
    </AppLayout>
  )
}
