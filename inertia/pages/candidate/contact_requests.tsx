import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Card } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import {
  CONTACT_LABELS,
  REQUEST_KIND_LABELS,
  type ContactStatus,
  type RequestKind,
} from '@domain/contact_requests'

export type CandidateRequest = {
  id: number
  kind: RequestKind
  status: ContactStatus
  applicationId: number | null
  createdAt: string
  expiresAt: string
  message: string
  company: { name: string; slug: string; isHouse: boolean }
  job: { title: string; client: string | null; path: string | null; isOpen: boolean }
  shared: {
    name: string
    email: string
    phone: string | null
    cv: { name: string; url: string } | null
  } | null
}

export default function ContactRequests(props: { requests: CandidateRequest[] }) {
  return (
    <AppLayout title="Contact requests">
      <h1 className="mb-2 text-2xl font-semibold">Contact requests</h1>
      <p className="mb-6 text-sm text-slate-600">
        Companies that found you and would like to talk, or invite you to apply. Whether they can
        find you is up to you:{' '}
        <Link href="/profile/visibility" className="text-brand-700 underline">
          see what they see
        </Link>
        .
      </p>
      {props.requests.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">Nobody has asked yet.</p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {props.requests.map((request) => (
              <li
                key={request.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div className="min-w-0">
                  <Link
                    href={`/contact-requests/${request.id}`}
                    className="font-medium break-words hover:underline"
                  >
                    {request.company.name}
                  </Link>
                  <p className="text-sm break-words text-slate-600">
                    {request.job.title} · {REQUEST_KIND_LABELS[request.kind]}{' '}
                    {new Date(request.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <StatusBadge status={request.status} label={CONTACT_LABELS[request.status]} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </AppLayout>
  )
}
