import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { HouseMark } from '~/components/house'
import { PlaceBadge } from '~/components/project_places'
import { Alert, Button, Card } from '~/components/ui'
import { OwnWorkCard, type OwnWorkSummary } from '~/components/work_checks'
import { formatCalendarDate } from '@domain/availability'
import { clientLine } from '@domain/house'
import {
  NOT_A_CONTRACT,
  formatPeriod,
  type Period,
  type PlaceStatus,
  type ProjectState,
} from '@domain/projects'

type Place = Period & {
  id: number
  status: PlaceStatus
  /** What this page shows; an answer to something else is refused. */
  stamp: string
  answerBy: string | null
  company: { name: string; isHouse: boolean; isSuspended: boolean }
  client: string | null
  title: string
  description: string
  skills: Array<{ name: string; required: boolean; minYears: number | null }>
  places: number
  state: ProjectState
  isFull: boolean
  moreAsked: boolean
  reason: string | null
  sameTime: Array<Period & { title: string; company: string }>
}

/** What a yes leads to right now, before anybody says it. */
function whatAYesMeans({ isFull, moreAsked, places, company }: Place) {
  if (isFull) {
    return 'All places are taken at the moment. If you say yes, you go on the waiting list, unless one opens before you answer.'
  }
  if (moreAsked) {
    return `${company.name} has asked more people than there are open places. The first to say yes get one. If all are taken when you answer, you go on the waiting list, and we tell you so at once.`
  }
  return `There ${places === 1 ? 'is one place' : `are ${places} places`}, and at the moment one is open for you. It is not kept: if all are taken when you answer, you go on the waiting list, and we tell you so at once.`
}

function Answer({ place }: { place: Place }) {
  const form = useForm({ stamp: place.stamp })
  const canAccept = !place.company.isSuspended && place.state === 'open'

  function accept(event: FormEvent) {
    event.preventDefault()
    // The offer may have changed while the page was open.
    form.transform(() => ({ stamp: place.stamp }))
    form.post(`/project-places/${place.id}/accept`)
  }

  return (
    <Card>
      <h2 className="mb-2 font-semibold">
        Would you like to take part? Answer by {formatCalendarDate(place.answerBy!)}
      </h2>
      <div className="mb-4 space-y-2 text-sm text-slate-700">
        {canAccept ? (
          <p>{whatAYesMeans(place)}</p>
        ) : (
          <p>
            {place.company.isSuspended
              ? `${place.company.name} is suspended on this site at the moment, so you cannot say yes now.`
              : 'The project takes nobody any more.'}
          </p>
        )}
        <p>
          {place.company.name} sees your answer. If you say no it sees "Said no" and cannot offer
          you a place in this project again.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        {canAccept ? (
          <form onSubmit={accept}>
            <Button disabled={form.processing}>
              {place.isFull ? 'Yes, put me on the waiting list' : 'Yes, I take part'}
            </Button>
          </form>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            if (confirm('Say no to this project? You cannot take it back.')) {
              router.post(`/project-places/${place.id}/decline`)
            }
          }}
        >
          No, thank you
        </Button>
      </div>
    </Card>
  )
}

function Inside({ place }: { place: Place }) {
  const { name } = place.company
  const waits = place.status === 'waiting'
  return (
    <Card>
      <h2 className="mb-2 font-semibold">
        {waits ? 'You are on the waiting list' : 'You have a place'}
      </h2>
      <div className="mb-4 space-y-2 text-sm text-slate-700">
        {waits ? (
          <>
            <p>
              You have no place. When one opens, {name} can offer it to you, and you decide again
              then. Nothing is promised, so you are free to take something else.
            </p>
            <p>
              The list is in the order of the answers. {name} can change the order; ask them if you
              want to know where you are on it.
            </p>
          </>
        ) : (
          <p>
            You {place.state === 'over' ? 'started' : 'start'} on{' '}
            {formatCalendarDate(place.startsOn)}. {name} gets in touch with you about the rest.
          </p>
        )}
      </div>
      {place.state === 'over' && !waits ? null : (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            const question = waits
              ? 'Leave the waiting list? You cannot come back to it by yourself.'
              : 'Give up your place? It opens for somebody else, and you cannot take it back.'
            if (confirm(question)) router.post(`/project-places/${place.id}/leave`)
          }}
        >
          {waits ? 'Leave the waiting list' : 'Give up my place'}
        </Button>
      )}
    </Card>
  )
}

function Ended({ place }: { place: Place }) {
  const text = {
    declined: 'You said no. There is nothing left to do.',
    ended: 'This offer ended without an answer from you. You do not have a place.',
    left: 'You have left. You do not have a place and are not on the waiting list.',
    removed: `${place.company.name} has ended this. You do not have a place and are not on the waiting list.`,
  }[place.status as 'declined' | 'ended' | 'left' | 'removed']
  return (
    <Alert kind="info">
      <p>{text}</p>
      {place.reason ? (
        <p className="mt-1 break-words">The reason they gave: {place.reason}</p>
      ) : null}
    </Alert>
  )
}

type Props = { place: Place; workCheck: OwnWorkSummary | null }

export default function ProjectPlace({ place, workCheck }: Props) {
  const isInside = place.status === 'placed' || place.status === 'waiting'
  return (
    <AppLayout title={`${place.title}: ${place.company.name}`}>
      <Link href="/applications" className="text-sm text-brand-700 hover:underline">
        Your applications
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold break-words">{place.title}</h1>
        <PlaceBadge status={place.status} mine />
      </div>
      <p className="mb-6 break-words text-slate-600">
        A project of {place.company.name}
        {place.client ? ` ${clientLine(place.client)}` : ''}
        <HouseMark company={place.company} />
      </p>
      <div className="space-y-6">
        {place.sameTime.length > 0 && (isInside || place.status === 'offered') ? (
          <Alert kind="info">
            You have a place in{' '}
            {place.sameTime
              .map((other) => `${other.title} at ${other.company} (${formatPeriod(other)})`)
              .join(', ')}{' '}
            at the same time. Only you see this; {place.company.name} is not told about places at
            other companies.
          </Alert>
        ) : null}
        <Card>
          <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">{place.endsOn ? 'From and to' : 'Start'}</dt>
              <dd>{formatPeriod(place)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Places</dt>
              <dd>{place.places}</dd>
            </div>
            {place.skills.length > 0 ? (
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Skills it asks for</dt>
                <dd className="break-words">
                  {place.skills
                    .map(
                      ({ name, minYears }) =>
                        name +
                        (minYears ? ` (${minYears} ${minYears === 1 ? 'year' : 'years'})` : '')
                    )
                    .join(', ')}
                </dd>
              </div>
            ) : null}
          </dl>
          <p className="text-sm break-words whitespace-pre-line text-slate-800">
            {place.description}
          </p>
        </Card>
        <p className="text-sm text-slate-700">{NOT_A_CONTRACT}</p>
        {place.status === 'offered' ? (
          <Answer place={place} />
        ) : isInside ? (
          <Inside place={place} />
        ) : (
          <Ended place={place} />
        )}
        <OwnWorkCard placeId={place.id} check={workCheck} />
      </div>
    </AppLayout>
  )
}
