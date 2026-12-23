import { Link, router, useForm } from '@inertiajs/react'
import { useId, useState, type FormEvent } from 'react'
import { Alert, Button, Card, Select, TextInput } from '~/components/ui'
import { useMay } from '~/lib/use_may'
import { LABEL_HINT, LABEL_LIMITS } from '@domain/labels'

export type LabelName = { id: number; name: string }

/** Null where nobody can have a label, for example after a withdrawal. */
export type LabelBoxData = {
  on: Array<LabelName & { by: string | null; at: string }>
  /** Names to choose from. Another one is made by typing it. */
  suggestions: string[]
} | null

const chip = 'inline-block rounded bg-slate-100 px-2 py-0.5 text-xs break-words text-slate-800'

export function LabelChips({ labels }: { labels: LabelName[] }) {
  if (!labels.length) return null
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      <span className="sr-only">Labels:</span>
      {labels.map((label) => (
        <span key={label.id} className={chip}>
          {label.name}
        </span>
      ))}
    </span>
  )
}

function LabelInput(props: {
  value: string
  onChange: (value: string) => void
  suggestions: string[]
  error?: string
}) {
  const id = useId()
  return (
    <div className="min-w-0 grow">
      <TextInput
        id={id}
        name="name"
        list={`${id}-names`}
        aria-label="Label"
        aria-invalid={props.error ? true : undefined}
        aria-describedby={`${id}-hint`}
        placeholder="Choose or write a new one"
        autoComplete="off"
        maxLength={LABEL_LIMITS.name}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
      <datalist id={`${id}-names`}>
        {props.suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {props.error ? (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {props.error}
        </p>
      ) : null}
      <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
        {LABEL_HINT}
      </p>
    </div>
  )
}

/** Somebody's labels, with putting on and taking off. `url` is of the application or contact. */
export function LabelBox({ url, box }: { url: string; box: NonNullable<LabelBoxData> }) {
  const form = useForm({ name: '' })
  const { on } = box

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`${url}/labels`, { preserveScroll: true, onSuccess: () => form.reset() })
  }

  return (
    <div className="space-y-3">
      {on.length ? (
        <ul className="space-y-2 text-sm">
          {on.map((label) => (
            <li key={label.id} className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <Link href={`/employer/labels/${label.id}`} className={`${chip} hover:underline`}>
                  {label.name}
                </Link>
                <span className="block text-xs text-slate-500">
                  {label.by ?? 'Former member'}, {new Date(label.at).toLocaleDateString()}
                </span>
              </span>
              <TakeOff url={url} label={label} />
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={submit} className="flex items-start gap-2">
        <LabelInput
          value={form.data.name}
          onChange={(name) => form.setData('name', name)}
          suggestions={box.suggestions.filter((name) => !on.some((label) => label.name === name))}
          error={form.errors.name}
        />
        <Button variant="secondary" disabled={form.processing || !form.data.name.trim()}>
          Add
        </Button>
      </form>
    </div>
  )
}

export function TakeOff(props: { url: string; label: LabelName; from?: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={`Take the label ${props.label.name} off${props.from ? ` ${props.from}` : ''}`}
      className="shrink-0 text-xs text-red-700 hover:underline disabled:opacity-60"
      onClick={() =>
        router.delete(`${props.url}/labels/${props.label.id}`, {
          preserveScroll: true,
          onStart: () => setBusy(true),
          onFinish: () => setBusy(false),
        })
      }
    >
      Take off
    </button>
  )
}

/** On the page of an applicant. */
export function LabelsCard({ applicationId, box }: { applicationId: number; box: LabelBoxData }) {
  if (!box) return null
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Labels</h2>
      <LabelBox url={`/employer/applications/${applicationId}`} box={box} />
    </Card>
  )
}

/** Below a contact who said yes. */
export function ContactLabels({ requestId, box }: { requestId: number; box?: LabelBoxData }) {
  if (!box) return null
  return (
    <details className="text-sm" open={box.on.length > 0}>
      <summary className="cursor-pointer text-slate-600">Labels</summary>
      <div className="mt-2 max-w-md">
        <LabelBox url={`/employer/contact-requests/${requestId}`} box={box} />
      </div>
    </details>
  )
}

/** To the lists across adverts. */
export function LabelsLink() {
  return useMay()('applicants.whole') ? (
    <Link href="/employer/labels" className="text-sm text-brand-700 hover:underline">
      Labels and lists
    </Link>
  ) : null
}

/* ------------------------------------------------- the list of applicants */

export type ListLabels = {
  filter: number | null
  /** The address asks for a label that is not there. */
  gone: boolean
  here: LabelName[]
  suggestions: string[]
}

type Href = (changes: Record<string, string | number | null>) => string

export function LabelFilter({ labels, href }: { labels: ListLabels; href: Href }) {
  if (!labels.here.length) return null
  return (
    <label className="flex items-center gap-2 text-sm text-slate-600">
      Label
      <Select
        name="label"
        className="w-52"
        value={labels.filter ?? ''}
        onChange={(event) => router.get(href({ label: event.target.value }))}
      >
        <option value="">All</option>
        {labels.here.map((label) => (
          <option key={label.id} value={label.id}>
            {label.name}
          </option>
        ))}
      </Select>
    </label>
  )
}

export function LabelGone({ labels, href }: { labels: ListLabels; href: Href }) {
  if (!labels.gone) return null
  return (
    <div className="mb-3">
      <Alert kind="info">
        This address asks for a label that is not here, or not any more.{' '}
        <Link href={href({ label: null })} className="underline">
          Show the list without it
        </Link>
      </Alert>
    </div>
  )
}

/** Which of the applicants on this page are ticked. Those of another page never are. */
export function useTicked(ids: number[]) {
  const [chosen, setChosen] = useState<number[]>([])
  const ticked = ids.filter((id) => chosen.includes(id))
  return {
    ids,
    ticked,
    toggle: (id: number) =>
      setChosen(ticked.includes(id) ? ticked.filter((other) => other !== id) : [...ticked, id]),
    all: () => setChosen(ticked.length === ids.length ? [] : ids),
    clear: () => setChosen([]),
  }
}

type Ticked = ReturnType<typeof useTicked>

export function TickApplicant(props: { id: number; name: string; ticked: Ticked }) {
  const { id, ticked } = props
  // Keeps the names below each other where somebody cannot be ticked.
  if (!ticked.ids.includes(id)) return <span className="w-4 shrink-0" />
  return (
    <input
      type="checkbox"
      aria-label={`Tick ${props.name}`}
      checked={ticked.ticked.includes(id)}
      onChange={() => ticked.toggle(id)}
      className="size-4 shrink-0"
    />
  )
}

/** Puts a label on everybody who is ticked, or takes it off, in one step. */
export function LabelTicked(props: { jobId: number; ticked: Ticked; suggestions: string[] }) {
  const { ids, ticked, all, clear } = props.ticked
  const form = useForm({ name: '' })
  if (!ids.length) return null

  function send(off: boolean) {
    form.transform((data) => ({ ...data, off, people: ticked }))
    form.post(`/employer/jobs/${props.jobId}/applicants/labels`, {
      preserveScroll: true,
      onSuccess: () => {
        form.reset()
        clear()
      },
    })
  }
  const blocked = form.processing || !form.data.name.trim()

  return (
    <div className="space-y-3 border-b border-slate-200 px-5 py-3 text-sm">
      <label className="flex w-fit items-center gap-4 text-slate-600">
        <input
          type="checkbox"
          checked={ticked.length === ids.length}
          onChange={all}
          className="size-4"
        />
        <span role="status">
          {ticked.length ? `${ticked.length} ticked` : 'Tick applicants to give them a label'}
        </span>
      </label>
      {ticked.length ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            send(false)
          }}
          className="flex max-w-2xl flex-wrap items-start gap-2 sm:flex-nowrap"
        >
          <LabelInput
            value={form.data.name}
            onChange={(name) => form.setData('name', name)}
            suggestions={props.suggestions}
            error={form.errors.name}
          />
          <Button variant="secondary" disabled={blocked} className="whitespace-nowrap">
            Put on
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={blocked}
            className="whitespace-nowrap"
            onClick={() => send(true)}
          >
            Take off
          </Button>
        </form>
      ) : null}
    </div>
  )
}
