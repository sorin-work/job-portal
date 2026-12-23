import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { ChatLink } from '~/components/chat'
import { Button, Card } from '~/components/ui'
import {
  NOTIFICATION_KINDS,
  SUMMARY_TIME,
  WAYS,
  waysFor,
  type NotificationKind,
  type Way,
} from '@domain/notification_kinds'

type Props = {
  choices: Array<{ kind: NotificationKind; way: Way }>
  email: string
  /** For whom somebody works, or null. */
  company: { name: string; isHouse: boolean; managesIntegrations: boolean } | null
}

function Choice(props: { kind: NotificationKind; way: Way; onChange: (way: Way) => void }) {
  const { kind, way, onChange } = props
  const { label, about } = NOTIFICATION_KINDS[kind]
  return (
    <fieldset className="py-4">
      <legend className="float-left text-sm font-semibold text-slate-900">{label}</legend>
      <p id={`${kind}-about`} className="clear-left text-sm text-slate-600">
        {about}
      </p>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        {waysFor(kind).map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={kind}
              value={value}
              checked={way === value}
              aria-describedby={`${kind}-about`}
              onChange={() => onChange(value)}
            />
            {WAYS[value]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export default function NotificationSettings({ choices, email, company }: Props) {
  const applies = choices.some(({ kind }) => NOTIFICATION_KINDS[kind].side === 'candidate')
  const form = useForm<{ choices: Partial<Record<NotificationKind, Way>> }>({
    choices: Object.fromEntries(choices.map(({ kind, way }) => [kind, way])),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    // For the hour of the summary.
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
    form.transform((data) => ({ ...data, timeZone }))
    form.put('/notifications/settings', { preserveScroll: true })
  }

  return (
    <AppLayout title="What you get by email">
      <p className="mb-2 text-sm">
        <Link href="/notifications" className="text-brand-700 underline">
          Notifications
        </Link>
      </p>
      <h1 className="mb-4 text-2xl font-semibold">What you get by email</h1>
      <Card>
        <p className="text-sm text-slate-700">
          Emails go to {email}. What is on this page is at the bell on this site, whatever you
          choose. The daily summary comes once a day, after {SUMMARY_TIME} in your time zone, with
          what you have not read by then. If there is nothing, there is no email.
        </p>
        <form onSubmit={submit}>
          <div className="divide-y divide-slate-100">
            {choices.map(({ kind }) => (
              <Choice
                key={kind}
                kind={kind}
                way={form.data.choices[kind] ?? 'now'}
                onChange={(way) => form.setData('choices', { ...form.data.choices, [kind]: way })}
              />
            ))}
          </div>
          <Button disabled={form.processing}>Save</Button>
        </form>
        <p className="mt-6 text-sm text-slate-600">
          {applies ? (
            <>
              Emails about your account and about money always come, and so does the receipt of an
              application.{' '}
              <Link href="/alerts" className="text-brand-700 underline">
                Job alerts
              </Link>{' '}
              have a page of their own.
            </>
          ) : (
            'Emails about your account, about money, about what stops working and about what a moderator decided always come.'
          )}
        </p>
      </Card>
      {company?.isHouse ? (
        <p className="mt-6 text-sm text-slate-700">
          Which news about the adverts of {company.name} concerns you at all is a choice on{' '}
          <Link href="/admin/house" className="text-brand-700 underline">
            the page of our own company
          </Link>
          .
        </p>
      ) : null}
      {/* What a whole company chooses, such as messages to a chat, is linked from here. */}
      {company ? <ChatLink mayConnect={company.managesIntegrations} /> : null}
    </AppLayout>
  )
}
