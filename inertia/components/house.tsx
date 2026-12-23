import { Link } from '@inertiajs/react'
import { Field, TextInput } from '~/components/ui'
import { CLIENT_MAX, HOUSE_MARK, clientLine } from '@domain/house'

/**
 * Everything the pages say about the company that runs the board and its
 * adverts. The spec is in docs/house-adverts.md.
 */

/** Next to the name of a company, for the one that runs the board. */
export function HouseMark(props: { company: { isHouse: boolean } }) {
  if (!props.company.isHouse) return null
  return (
    <span className="ml-2 inline-block rounded-full bg-brand-100 px-2 py-0.5 align-middle text-xs font-medium whitespace-nowrap text-brand-800">
      {HOUSE_MARK}
    </span>
  )
}

/** "for a logistics company in Rotterdam", under the company's own name. */
export function ClientLine(props: { client: string | null }) {
  if (!props.client) return null
  return <p className="text-sm break-words text-slate-600">{clientLine(props.client)}</p>
}

/** On the advert: who the employer on this site is, and who is not. */
export function ClientNote(props: { company: string; client: string | null }) {
  if (!props.client) return null
  return (
    <p className="mt-2 text-sm break-words text-slate-700">
      {props.company} is looking for somebody {clientLine(props.client)}. The client has no account
      here: applications go to {props.company}.
    </p>
  )
}

/** On the application form of the board's own adverts. */
export function HouseReaders(props: { company: string; isHouse: boolean }) {
  if (!props.isHouse) return null
  return (
    <p className="text-xs text-slate-500">
      {props.company} runs this site. The people who read this application are its admins and the
      colleagues they invited.
    </p>
  )
}

export function ClientField(props: {
  value: string
  onChange: (value: string) => void
  error?: string
}) {
  return (
    <Field
      label="Client (optional)"
      name="client"
      error={props.error}
      hint="If this job is at a client: “a logistics company in Rotterdam” shows as “for a logistics company in Rotterdam”. Everyone can read it, so leave out a name the client does not want to see here."
    >
      <TextInput
        name="client"
        maxLength={CLIENT_MAX}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </Field>
  )
}

/** Below the navigation while an admin works in the employer area. */
export function HouseBar(props: { name: string }) {
  return (
    <div className="border-t border-brand-100 bg-brand-50">
      <p className="mx-auto max-w-6xl px-4 py-2 text-sm text-brand-800">
        You are working for <strong>{props.name}</strong>, the company that runs this site.{' '}
        <Link href="/admin/house" className="underline">
          Settings
        </Link>
      </p>
    </div>
  )
}

/** For an admin who is about to decide about the board's own advert. */
export function OwnAdvertNote(props: { company: string; byYou: boolean }) {
  return (
    <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      This is an advert of {props.company}, so of this site itself
      {props.byYou ? ', and you wrote it' : ''}. If you worked on it, let another admin decide. What
      you do here is recorded as a decision about our own advert.
    </p>
  )
}

/** On the company page: admins are owners without being in the list. */
export function AdminsAreOwners() {
  return (
    <p className="mb-3 text-sm text-slate-600">
      Every admin of this site works here as an owner. Below are the people who were invited; what
      they see here depends on their role, and they see nothing of the moderation.
    </p>
  )
}
