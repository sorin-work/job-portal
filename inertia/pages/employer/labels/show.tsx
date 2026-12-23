import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { TakeOff } from '~/components/labels'
import Pagination from '~/components/pagination'
import StatusBadge from '~/components/status_badge'
import { Card, Select } from '~/components/ui'
import { CONTACT_STAGE, CONTACT_STAGE_LABEL } from '@domain/labels'
import { STAGES, STAGE_LABELS, type Stage } from '@domain/pipeline'

type Person = {
  applicationId: number | null
  contactId: number | null
  name: string
  headline: string | null
  /** Only for contacts: applicants have a page with all of that. */
  email: string | null
  stage: Stage | null
  job: { id: number; title: string }
  by: string | null
  at: string
}

type Props = {
  label: { id: number; name: string }
  filter: { stage: Stage | typeof CONTACT_STAGE | null; jobId: number | null }
  adverts: Array<{ id: number; title: string }>
  total: number
  meta: { currentPage: number; lastPage: number }
  people: Person[]
}

export default function LabelPeople(props: Props) {
  const { label, filter, adverts, people } = props
  const href = (changes: Record<string, string | number | null>) => {
    const values = { stage: filter.stage, advert: filter.jobId, page: 1, ...changes }
    const params = new URLSearchParams()
    if (values.stage) params.set('stage', String(values.stage))
    if (values.advert) params.set('advert', String(values.advert))
    if (Number(values.page) > 1) params.set('page', String(values.page))
    const query = params.toString()
    return `/employer/labels/${label.id}${query ? `?${query}` : ''}`
  }
  const filtered = filter.stage !== null || filter.jobId !== null

  return (
    <AppLayout title={label.name} wide>
      <Link href="/employer/labels" className="text-sm text-brand-700 hover:underline">
        Labels and lists
      </Link>
      <h1 className="mb-1 text-2xl font-semibold break-words">{label.name}</h1>
      <p className="mb-6 text-sm text-slate-600">
        {props.total === 1 ? '1 person' : `${props.total} people`}
        {filtered ? ' with this filter' : ''}. Somebody who applied to two adverts is here for each
        application with this label.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm text-slate-600">
        <label className="flex items-center gap-2">
          Stage
          <Select
            name="stage"
            className="w-52"
            value={filter.stage ?? ''}
            onChange={(event) => router.get(href({ stage: event.target.value }))}
          >
            <option value="">All</option>
            {STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {STAGE_LABELS[stage]}
              </option>
            ))}
            <option value={CONTACT_STAGE}>{CONTACT_STAGE_LABEL}</option>
          </Select>
        </label>
        <label className="flex items-center gap-2">
          Advert
          <Select
            name="advert"
            className="w-72"
            value={filter.jobId ?? ''}
            onChange={(event) => router.get(href({ advert: event.target.value }))}
          >
            <option value="">All</option>
            {adverts.map((advert) => (
              <option key={advert.id} value={advert.id}>
                {advert.title}
              </option>
            ))}
          </Select>
        </label>
        {filtered ? (
          <Link href={href({ stage: null, advert: null })} className="text-brand-700 underline">
            Clear
          </Link>
        ) : null}
      </div>

      {people.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            {filtered ? 'Nobody with this label fits the filter.' : 'Nobody has this label now.'}
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {people.map((person) => {
              const url = person.applicationId
                ? `/employer/applications/${person.applicationId}`
                : `/employer/contact-requests/${person.contactId}`
              return (
                <li
                  key={url}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3"
                >
                  <div className="min-w-0">
                    {person.applicationId ? (
                      <Link href={url} className="font-medium hover:underline">
                        {person.name}
                      </Link>
                    ) : (
                      <span className="font-medium">{person.name}</span>
                    )}
                    {person.headline ? (
                      <span className="block text-sm break-words text-slate-600">
                        {person.headline}
                      </span>
                    ) : null}
                    {person.email ? (
                      <a
                        href={`mailto:${person.email}`}
                        className="block text-sm break-words text-brand-700 underline"
                      >
                        {person.email}
                      </a>
                    ) : null}
                    <Link
                      href={`/employer/jobs/${person.job.id}/applicants`}
                      className="block text-sm break-words text-slate-600 hover:underline"
                    >
                      {person.job.title}
                    </Link>
                    <span className="block text-xs text-slate-500">
                      Labelled by {person.by ?? 'a former member'},{' '}
                      {new Date(person.at).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <StatusBadge
                      status={person.stage ?? 'accepted'}
                      label={person.stage ? STAGE_LABELS[person.stage] : CONTACT_STAGE_LABEL}
                    />
                    <TakeOff url={url} label={label} from={person.name} />
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
      <Pagination
        currentPage={props.meta.currentPage}
        lastPage={props.meta.lastPage}
        href={(page) => href({ page })}
      />
    </AppLayout>
  )
}
