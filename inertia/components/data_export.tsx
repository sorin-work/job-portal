import { Link } from '@inertiajs/react'
import { Card } from '~/components/ui'
import { EXPORT_KEEP_DAYS } from '@domain/data_export'

/** On the account page: a way to one's own data for everybody. */
export function YourData({ role, contact }: { role: string; contact: string }) {
  return (
    <Card className="mt-6">
      <h2 className="mb-2 text-lg font-semibold">Your data</h2>
      {role === 'candidate' ? (
        <p className="text-sm text-slate-700">
          You can download everything this site has stored about you: your profile, applications,
          interviews, files and more, in one ZIP file. We put it together for you and keep it for{' '}
          {EXPORT_KEEP_DAYS} days.{' '}
          <Link href="/account/export" className="text-brand-700 underline">
            Download your data
          </Link>
        </p>
      ) : (
        <p className="text-sm text-slate-700">
          About you we store what is on this page, what is new at your bell, what you chose for your
          emails, and what you wrote and did here with its date
          {role === 'admin' ? '' : ', which is in the activity log of your company'}. Adverts and
          applicants belong to the company and not to you, so there is no file to download here. If
          you want a copy of what is about you, write to{' '}
          <a href={`mailto:${contact}`} className="text-brand-700 underline">
            {contact}
          </a>{' '}
          from the email address of your account.
        </p>
      )}
    </Card>
  )
}
