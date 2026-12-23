import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { whenOf, type Span } from '~/components/talk_card'
import { FormLink } from '~/components/interview_forms'
import TimesFields, { nextTime, timesAreClear, type TimesForm } from '~/components/talk_times'
import { deviceZone } from '~/components/time_zone'
import { Alert, Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'
import { formatTimeZone } from '@domain/availability'
import {
  TALK_LIMITS,
  TALK_MINUTES,
  TALK_MINUTES_DEFAULT,
  TALK_PLACES,
  TALK_PLACE_MAX,
  listNames,
  type TalkEnd,
  type TalkPlace,
  type TalkState,
} from '@domain/talk'

type Slot = Span & { state: 'free' | 'taken' | 'late' | 'booked'; takenBy: string[] }

type Talk = {
  id: number
  state: TalkState
  onHold: boolean
  canChange: boolean
  cancelledBy: TalkEnd | null
  minutes: number
  placeKind: TalkPlace
  place: string
  message: string | null
  people: Array<{ id: number; name: string }>
  booked: Span | null
  asked: boolean
  note: string | null
  times: Slot[]
}

type Props = {
  application: { id: number; name: string; job: { id: number; title: string } }
  active: boolean
  applicantZone: string | null
  people: Array<{ id: number; name: string; me: boolean; isGiven: boolean }>
  talk: Talk | null
  earlier: Array<{ id: number; state: TalkState; booked: Span | null }>
}

type Errors = Record<string, string | undefined>

type DetailsForm = { placeKind: TalkPlace; place: string; people: number[]; message: string }

const PLACE_FIELDS: Record<TalkPlace, { label: string; hint: string; placeholder: string }> = {
  link: {
    label: 'Link to the meeting',
    hint: 'Starts with https://. The applicant sees it once a time is booked.',
    placeholder: 'https://',
  },
  phone: {
    label: 'Number the applicant calls',
    hint: 'With the country in front. The applicant sees it once a time is booked.',
    placeholder: '+49 30 1234567',
  },
  address: {
    label: 'Address',
    hint: 'The applicant sees it before picking a time.',
    placeholder: 'Street, house number, city, where to ring',
  },
}

function DetailsFields(props: {
  value: DetailsForm
  onChange: (value: Partial<DetailsForm>) => void
  people: Props['people']
  errors: Errors
}) {
  const { value, onChange, people, errors } = props
  const place = PLACE_FIELDS[value.placeKind]
  return (
    <div className="space-y-4">
      <Field label="How you talk" name="placeKind" error={errors.placeKind}>
        <Select
          name="placeKind"
          value={value.placeKind}
          onChange={(e) => onChange({ placeKind: e.target.value as TalkPlace, place: '' })}
        >
          {Object.entries(TALK_PLACES).map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={place.label} name="place" error={errors.place} hint={place.hint}>
        <TextInput
          name="place"
          maxLength={TALK_PLACE_MAX}
          placeholder={place.placeholder}
          value={value.place}
          onChange={(e) => onChange({ place: e.target.value })}
          required
        />
      </Field>
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-slate-700">Who takes part</legend>
        <div className="space-y-1">
          {people.map((person) => (
            <label key={person.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={value.people.includes(person.id)}
                onChange={(e) =>
                  onChange({
                    people: e.target.checked
                      ? [...value.people, person.id]
                      : value.people.filter((id) => id !== person.id),
                  })
                }
              />
              {person.name}
              {person.me ? ' (you)' : ''}
              {person.isGiven ? ', interviewer' : ''}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500">
          The applicant sees these names. Everybody gets the booking by email.
          {people.some((person) => person.isGiven)
            ? ' Choosing an interviewer lets them see this applicant.'
            : ''}
        </p>
        {errors.people ? <p className="mt-1 text-sm text-red-700">{errors.people}</p> : null}
      </fieldset>
      <Field
        label="A few words to the applicant"
        name="message"
        error={errors.message}
        hint="Optional, such as what the talk is about."
      >
        <TextArea
          name="message"
          rows={3}
          maxLength={TALK_LIMITS.message}
          value={value.message}
          onChange={(e) => onChange({ message: e.target.value })}
        />
      </Field>
    </div>
  )
}

/** The first offer, or a new one after the last talk. */
function OfferForm({ application, people, applicantZone, talk }: Props) {
  const working = new Set(people.map((person) => person.id))
  const before = talk?.people.map((person) => person.id).filter((id) => working.has(id)) ?? []
  const form = useForm<TimesForm & DetailsForm & { minutes: number }>({
    zone: deviceZone(),
    times: [nextTime([])],
    minutes: talk?.minutes ?? TALK_MINUTES_DEFAULT,
    placeKind: talk?.placeKind ?? 'link',
    place: talk?.place ?? '',
    people: before.length ? before : people.filter((person) => person.me).map(({ id }) => id),
    message: '',
  })
  const errors = form.errors as Errors

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/applications/${application.id}/talk`, { preserveScroll: true })
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card>
        <h2 className="mb-1 font-semibold">Times you offer</h2>
        <p className="mb-4 text-sm text-slate-600">
          The applicant picks one of them. You can offer the same time to several applicants: the
          first one gets it, and the others do not see it any more.
        </p>
        <div className="mb-4 max-w-xs">
          <Field label="Length" name="minutes" error={errors.minutes}>
            <Select
              name="minutes"
              value={form.data.minutes}
              onChange={(e) => form.setData('minutes', Number(e.target.value))}
            >
              {TALK_MINUTES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <TimesFields
          value={form.data}
          onChange={(value) => form.setData((data) => ({ ...data, ...value }))}
          minutes={form.data.minutes}
          applicantZone={applicantZone}
          errors={errors}
        />
      </Card>
      <Card>
        <h2 className="mb-4 font-semibold">The talk</h2>
        <DetailsFields
          value={form.data}
          onChange={(value) => form.setData((data) => ({ ...data, ...value }))}
          people={people}
          errors={errors}
        />
      </Card>
      <Button disabled={form.processing || !timesAreClear(form.data) || !form.data.people.length}>
        Send the times to {application.name}
      </Button>
    </form>
  )
}

function MoreTimes(props: { talk: Talk; name: string; applicantZone: string | null }) {
  const { talk, name } = props
  const booked = talk.state === 'booked'
  const empty = () => ({ zone: deviceZone(), times: [nextTime([])] })
  const form = useForm<TimesForm & { insteadOf?: number }>(empty())

  function submit(event: FormEvent) {
    event.preventDefault()
    if (booked && !confirm(`Give up the booked time? ${name} is asked to pick another one.`)) return
    form.transform((data) => ({ ...data, insteadOf: booked ? talk.booked!.id : undefined }))
    form.post(`/employer/talks/${talk.id}/times`, {
      preserveScroll: true,
      onSuccess: () => form.setData(empty()),
    })
  }

  return (
    <Card>
      <h2 className="mb-1 font-semibold">{booked ? 'Move the talk' : 'Offer more times'}</h2>
      <p className="mb-4 text-sm text-slate-600">
        {booked
          ? `The booked time is given up at once, and ${name} picks one of the times that are on offer then.`
          : `${name} gets an email about them.`}
      </p>
      <form onSubmit={submit} className="space-y-4">
        <TimesFields
          value={form.data}
          onChange={(value) => form.setData((data) => ({ ...data, ...value }))}
          minutes={talk.minutes}
          applicantZone={props.applicantZone}
          errors={form.errors as Errors}
        />
        <Button variant="secondary" disabled={form.processing || !timesAreClear(form.data)}>
          {booked ? 'Give up the time and offer these' : 'Offer these times'}
        </Button>
      </form>
    </Card>
  )
}

function ChangeDetails({ talk, people }: { talk: Talk; people: Props['people'] }) {
  const working = new Set(people.map((person) => person.id))
  const form = useForm<DetailsForm>({
    placeKind: talk.placeKind,
    place: talk.place,
    people: talk.people.map((person) => person.id).filter((id) => working.has(id)),
    message: talk.message ?? '',
  })
  return (
    <Card>
      <h2 className="mb-4 font-semibold">Place and people</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          form.put(`/employer/talks/${talk.id}`, { preserveScroll: true })
        }}
        className="space-y-4"
      >
        <DetailsFields
          value={form.data}
          onChange={(value) => form.setData((data) => ({ ...data, ...value }))}
          people={people}
          errors={form.errors as Errors}
        />
        <Button variant="secondary" disabled={form.processing || !form.data.people.length}>
          Save
        </Button>
      </form>
    </Card>
  )
}

const SLOT_NOTES: Record<Slot['state'], (slot: Slot) => string> = {
  free: () => 'On offer',
  booked: () => 'Booked',
  late: () => 'Not on offer any more: too soon or in the past',
  taken: (slot) =>
    `Hidden from the applicant: ${listNames(slot.takenBy)} ${slot.takenBy.length > 1 ? 'have' : 'has'} another talk then`,
}

const ENDED: Record<TalkEnd, (name: string) => string> = {
  candidate: (name) => `${name} cancelled this talk.`,
  team: () => 'Your team cancelled this talk.',
  closed: () => 'This talk was cancelled because the application was closed.',
  left: () => 'This talk was cancelled because nobody who was to take part works for you any more.',
}

function TalkStatus({ talk, name, zone }: { talk: Talk; name: string; zone: string }) {
  const [busy, setBusy] = useState(false)
  const current = talk.state === 'open' || talk.state === 'booked'
  const options = {
    preserveScroll: true,
    onStart: () => setBusy(true),
    onFinish: () => setBusy(false),
  }
  return (
    <Card>
      <h2 className="mb-3 font-semibold">
        {
          {
            open: `Waiting for ${name} to pick a time`,
            booked: 'Booked',
            over: 'The last talk',
            cancelled: 'Cancelled',
          }[talk.state]
        }
      </h2>
      {talk.booked ? (
        <p className={talk.state === 'cancelled' ? 'mb-3 line-through' : 'mb-3 font-medium'}>
          {whenOf(talk.booked, zone)}
        </p>
      ) : null}
      {talk.state === 'cancelled' ? (
        <p className="mb-3 text-sm text-slate-600">{ENDED[talk.cancelledBy ?? 'closed'](name)}</p>
      ) : null}
      {talk.asked ? (
        <div className="mb-3">
          <Alert kind="info">None of the times suits {name}. Please offer others.</Alert>
        </div>
      ) : null}
      {talk.note ? (
        <div className="mb-3 rounded-md bg-slate-50 p-3 text-sm">
          <p className="text-xs text-slate-500">{name} wrote</p>
          <p className="break-words whitespace-pre-line">{talk.note}</p>
        </div>
      ) : null}
      {current && !talk.people.length ? (
        <div className="mb-3">
          <Alert kind="error">
            Nobody who was to take part can open this applicant any more, so {name} sees no times.
            Choose somebody else below.
          </Alert>
        </div>
      ) : null}
      {current ? (
        <>
          <p className="mb-3 text-sm text-slate-600">
            {talk.minutes} minutes. {TALK_PLACES[talk.placeKind]}:{' '}
            <span className="break-all">{talk.place}</span>
          </p>
          <ul className="divide-y divide-slate-100 text-sm">
            {talk.times.map((slot) => (
              <li key={slot.id} className="flex items-center justify-between gap-4 py-2">
                <span>
                  {whenOf(slot, zone)}
                  <span className="block text-xs text-slate-500">
                    {SLOT_NOTES[slot.state](slot)}
                  </span>
                </span>
                {slot.state === 'booked' ? null : (
                  <Button
                    type="button"
                    variant="link"
                    disabled={busy}
                    aria-label={`Withdraw ${whenOf(slot, zone)}`}
                    onClick={() =>
                      router.delete(`/employer/talks/${talk.id}/times/${slot.id}`, options)
                    }
                  >
                    Withdraw
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {talk.canChange ? (
            <Button
              type="button"
              variant="danger"
              className="mt-4"
              disabled={busy}
              onClick={() => {
                if (confirm(`Cancel the talk? ${name} gets an email.`)) {
                  router.post(`/employer/talks/${talk.id}/cancel`, {}, options)
                }
              }}
            >
              Cancel the talk
            </Button>
          ) : null}
        </>
      ) : null}
    </Card>
  )
}

export default function ApplicantTalk(props: Props) {
  const { application, active, talk, earlier } = props
  const zone = deviceZone()
  const current = talk?.state === 'open' || talk?.state === 'booked'
  const changeable = active && current && talk!.canChange && !talk!.onHold
  return (
    <AppLayout title={`Talk with ${application.name}`}>
      <Link
        href={`/employer/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {application.name}, {application.job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Talk with {application.name}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        Booking a talk does not move the application to another stage. Times on this page are in{' '}
        {formatTimeZone(zone)}, the time zone of this device.
      </p>
      <div className="max-w-3xl space-y-6">
        {current && talk!.onHold ? (
          <Alert kind="info">
            Nothing can be booked while the advert is hidden or the company is suspended. You can
            still cancel.
          </Alert>
        ) : null}
        {talk ? <TalkStatus talk={talk} name={application.name} zone={zone} /> : null}
        <FormLink applicationId={application.id} talk={talk?.state} />
        {changeable ? (
          <>
            <MoreTimes
              key={`times-${talk!.state}`}
              talk={talk!}
              name={application.name}
              applicantZone={props.applicantZone}
            />
            <ChangeDetails key={`details-${talk!.id}`} talk={talk!} people={props.people} />
          </>
        ) : null}
        {!current && active ? <OfferForm {...props} /> : null}
        {!active && !talk ? (
          <Alert kind="info">This application is closed, so there is nobody to talk to.</Alert>
        ) : null}
        {earlier.length > 0 ? (
          <Card>
            <h2 className="mb-3 font-semibold">Earlier talks</h2>
            <ul className="space-y-2 text-sm">
              {earlier.map((old) => (
                <li key={old.id}>
                  {old.booked ? whenOf(old.booked, zone) : 'No time was booked'}
                  {old.state === 'cancelled' ? ', cancelled' : ''}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </AppLayout>
  )
}
