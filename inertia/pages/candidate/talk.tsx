import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { whenOf, type Span } from '~/components/talk_card'
import { ZoneField, deviceZone } from '~/components/time_zone'
import { Alert, Button, Card, Field, TextArea } from '~/components/ui'
import { isTimeZone } from '@domain/availability'
import { formatDay, formatSpan, formatZone } from '@domain/local_time'
import {
  TALK_LIMITS,
  TALK_PLACES,
  listNames,
  type TalkEnd,
  type TalkPlace,
  type TalkState,
} from '@domain/talk'

type Talk = {
  id: number
  applicationId: number
  state: TalkState
  onHold: boolean
  canPick: boolean
  canCancel: boolean
  cancelledBy: TalkEnd | null
  job: { title: string; company: string }
  minutes: number
  message: string | null
  people: string[]
  place: { kind: TalkPlace; text: string | null }
  placeBefore: string
  booked: Span | null
  times: Span[]
  asked: boolean
  note: string | null
  timeZone: string | null
}

/** The times on offer, by day in the chosen zone. */
function Times({ talk, zone }: { talk: Talk; zone: string }) {
  const [chosen, setChosen] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const moving = talk.state === 'booked'
  const picked = talk.times.find((time) => time.id === chosen)
  const days = new Map<string, Span[]>()
  for (const time of talk.times) {
    const day = formatDay(new Date(time.from), zone)
    days.set(day, [...(days.get(day) ?? []), time])
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!picked) return
    router.post(
      `/talks/${talk.id}/pick`,
      { slot: picked.id, insteadOf: moving ? talk.booked!.id : undefined, zone },
      {
        preserveScroll: true,
        onStart: () => setSending(true),
        onFinish: () => setSending(false),
      }
    )
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {[...days].map(([day, times]) => (
        <fieldset key={day}>
          <legend className="mb-2 text-sm font-medium text-slate-700">{day}</legend>
          <div className="flex flex-wrap gap-2">
            {times.map((time) => (
              <label
                key={time.id}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm has-checked:border-brand-600 has-checked:bg-brand-50"
              >
                <input
                  type="radio"
                  name="slot"
                  value={time.id}
                  checked={chosen === time.id}
                  onChange={() => setChosen(time.id)}
                />
                {formatSpan(new Date(time.from), new Date(time.to), zone)}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <p className="text-sm text-slate-600" aria-live="polite">
        {picked ? whenOf(picked, zone) : null}
      </p>
      <Button disabled={!picked || sending}>
        {moving ? 'Move the talk to this time' : 'Book this time'}
      </Button>
    </form>
  )
}

function NoneFits({ talk }: { talk: Talk }) {
  const form = useForm({ note: '' })
  if (talk.asked) {
    return (
      <p className="text-sm text-slate-600">
        The company knows that no time suits you. You get an email when there are others.
        {talk.note ? ` You wrote: ${talk.note}` : ''}
      </p>
    )
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        form.post(`/talks/${talk.id}/none-fits`, { preserveScroll: true })
      }}
      className="space-y-3"
    >
      <Field
        label="When would it suit you?"
        name="note"
        error={form.errors.note}
        hint="Optional. Only this company reads it."
      >
        <TextArea
          name="note"
          rows={3}
          maxLength={TALK_LIMITS.note}
          value={form.data.note}
          onChange={(e) => form.setData('note', e.target.value)}
        />
      </Field>
      <Button variant="secondary" disabled={form.processing}>
        Ask for other times
      </Button>
    </form>
  )
}

function Cancel({ talk }: { talk: Talk }) {
  const form = useForm({ note: '' })
  const booked = talk.state === 'booked'
  return (
    <Card>
      <h2 className="mb-2 font-semibold">
        {booked ? 'You cannot make it?' : 'You would rather not talk?'}
      </h2>
      <p className="mb-3 text-sm text-slate-600">
        {booked
          ? 'The company is told at once. Your application stays as it is.'
          : 'You can say no to the talk. Your application stays as it is.'}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (confirm(booked ? 'Cancel this talk?' : 'Say no to this talk?')) {
            form.post(`/talks/${talk.id}/cancel`, { preserveScroll: true })
          }
        }}
        className="space-y-3"
      >
        <Field
          label="A note to the company"
          name="cancel-note"
          error={form.errors.note}
          hint="Optional, for example when it would suit you instead."
        >
          <TextArea
            name="cancel-note"
            rows={2}
            maxLength={TALK_LIMITS.note}
            value={form.data.note}
            onChange={(e) => form.setData('note', e.target.value)}
          />
        </Field>
        <Button variant="secondary" disabled={form.processing}>
          {booked ? 'Cancel the talk' : 'Say no'}
        </Button>
      </form>
    </Card>
  )
}

function Place({ talk }: { talk: Talk }) {
  const { kind, text } = talk.place
  if (!text) return <>{talk.placeBefore}</>
  if (kind === 'link') {
    return (
      <a
        href={text}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="break-all text-brand-700 underline"
      >
        {text}
      </a>
    )
  }
  if (kind === 'phone') {
    return (
      <a href={`tel:${text.replace(/[^\d+]/g, '')}`} className="text-brand-700 underline">
        {text}
      </a>
    )
  }
  return <>{text}</>
}

const ENDED: Record<TalkEnd, string> = {
  candidate: 'You cancelled this talk.',
  team: 'The company cancelled this talk.',
  closed: 'This application is closed, so the talk does not take place.',
  left: 'The talk cannot take place at this time: whoever was to take part is not available any more. The company can offer you new times.',
}

export default function CandidateTalk({ talk }: { talk: Talk }) {
  const [zone, setZone] = useState(() =>
    talk.timeZone && isTimeZone(talk.timeZone) ? talk.timeZone : deviceZone()
  )
  const { state, booked } = talk
  const current = state === 'open' || state === 'booked'

  return (
    <AppLayout title={`Talk: ${talk.job.title}`}>
      <Link
        href={`/applications/${talk.applicationId}`}
        className="text-sm text-brand-700 hover:underline"
      >
        Your application
      </Link>
      <h1 className="text-2xl font-semibold">
        {state === 'booked' ? 'Your talk is booked' : 'A talk with the company'}
      </h1>
      <p className="mt-1 mb-6 text-slate-600">
        {talk.job.title}, {talk.job.company}
      </p>

      <div className="max-w-3xl space-y-6">
        {state === 'cancelled' ? <Alert kind="info">{ENDED[talk.cancelledBy!]}</Alert> : null}
        {state === 'over' ? <Alert kind="info">This talk is over.</Alert> : null}
        {current && talk.onHold ? (
          <Alert kind="info">
            This talk is on hold, because the advert is not online at the moment. Please do not go
            there before this page says otherwise. You can still cancel.
          </Alert>
        ) : null}

        <Card>
          {booked ? (
            <p
              className={
                state === 'booked' ? 'mb-4 text-lg font-medium' : 'mb-4 text-slate-500 line-through'
              }
            >
              {whenOf(booked, zone)}
            </p>
          ) : null}
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-slate-500">Length</dt>
              <dd>{talk.minutes} minutes</dd>
            </div>
            {current && !talk.onHold ? (
              <div>
                <dt className="text-slate-500">{TALK_PLACES[talk.place.kind]}</dt>
                <dd>
                  <Place talk={talk} />
                </dd>
              </div>
            ) : null}
            {talk.people.length ? (
              <div>
                <dt className="text-slate-500">You talk to</dt>
                <dd>{listNames(talk.people)}</dd>
              </div>
            ) : null}
            {talk.message ? (
              <div>
                <dt className="text-slate-500">From the company</dt>
                <dd className="break-words whitespace-pre-line">{talk.message}</dd>
              </div>
            ) : null}
          </dl>
          <div className="mt-4 max-w-sm">
            <ZoneField label="Times are shown for" value={zone} onChange={setZone} />
          </div>
        </Card>

        {talk.canPick && (state === 'open' || talk.times.length > 0) ? (
          <Card>
            <h2 className="mb-1 font-semibold">
              {state === 'open' ? 'Pick a time' : 'Move it to another time'}
            </h2>
            {talk.times.length > 0 ? (
              <>
                <p className="mb-4 text-sm text-slate-600">
                  In {formatZone(new Date(talk.times[0].from), zone)}.
                </p>
                <Times key={`${state}${booked?.id}`} talk={talk} zone={zone} />
              </>
            ) : (
              <p className="text-sm text-slate-600">
                There is no time to choose from at the moment. You can ask for others below.
              </p>
            )}
          </Card>
        ) : null}

        {talk.canPick && state === 'open' ? (
          <Card>
            <h2 className="mb-2 font-semibold">Does no time suit you?</h2>
            <NoneFits talk={talk} />
          </Card>
        ) : null}

        {talk.canCancel ? <Cancel talk={talk} /> : null}
      </div>
    </AppLayout>
  )
}
