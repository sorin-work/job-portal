import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { YourData } from '~/components/data_export'
import { ReferralsHint } from '~/components/referrals'
import { Button, Card, Field, TextInput } from '~/components/ui'

type Props = {
  account: { email: string; fullName: string; role: string; createdAt: string }
  /** Where people write to who run this site. */
  contact: string
}

function PasswordForm() {
  const form = useForm({ currentPassword: '', password: '', passwordConfirmation: '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/account/password', { preserveScroll: true, onFinish: () => form.reset() })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Current password" name="currentPassword" error={form.errors.currentPassword}>
        <TextInput
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={form.data.currentPassword}
          onChange={(e) => form.setData('currentPassword', e.target.value)}
          required
        />
      </Field>
      <Field
        label="New password"
        name="password"
        error={form.errors.password}
        hint="At least 10 characters."
      >
        <TextInput
          name="password"
          type="password"
          autoComplete="new-password"
          value={form.data.password}
          onChange={(e) => form.setData('password', e.target.value)}
          required
        />
      </Field>
      <Field
        label="Repeat the new password"
        name="passwordConfirmation"
        error={form.errors.passwordConfirmation}
      >
        <TextInput
          name="passwordConfirmation"
          type="password"
          autoComplete="new-password"
          value={form.data.passwordConfirmation}
          onChange={(e) => form.setData('passwordConfirmation', e.target.value)}
          required
        />
      </Field>
      <Button disabled={form.processing}>Change password</Button>
    </form>
  )
}

function DeleteAccount(props: { role: string }) {
  const form = useForm({ password: '' })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!confirm('Delete your account for good? This cannot be undone.')) return
    form.post('/account/delete', { onFinish: () => form.reset() })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {props.role === 'candidate' ? (
        <p className="text-sm text-slate-700">
          Your profile, CV, saved jobs and alerts are deleted, and so are the contact requests you
          got, with the details you shared through them. Applications you sent stay with the
          companies as anonymous entries: your name, contact details, CV, cover letter and answers
          are removed from them. A company that fetched an application into a system of its own is
          told to delete that copy; we cannot do it there. An offer you accepted stays with that
          company, with your name: print it first if you want to keep it. If you work for a company
          here, weeks that are not approved are deleted; approved hours stay with the company
          without your notes. If you had your identity checked, we ask the provider to delete your
          documents.
        </p>
      ) : (
        <p className="text-sm text-slate-700">
          Your account is removed from the company. The company, its adverts and its applicants stay
          with your colleagues. If you are the only owner, make someone else owner first. If nobody
          else is in the company, its open adverts are closed, and if it pays for a plan here, that
          ends at once.
        </p>
      )}
      <Field label="Your password" name="deletePassword" error={errors.deletePassword}>
        <TextInput
          name="deletePassword"
          type="password"
          autoComplete="current-password"
          value={form.data.password}
          onChange={(e) => form.setData('password', e.target.value)}
          required
        />
      </Field>
      <Button variant="danger" disabled={form.processing}>
        Delete my account
      </Button>
    </form>
  )
}

export default function AccountSettings({ account, contact }: Props) {
  return (
    <AppLayout title="Account">
      <h1 className="mb-6 text-2xl font-semibold">Account</h1>
      <Card className="mb-6">
        <dl className="grid gap-3 text-sm md:grid-cols-3">
          <div>
            <dt className="text-slate-500">Email</dt>
            <dd>{account.email}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Account type</dt>
            <dd className="capitalize">{account.role}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Member since</dt>
            <dd>{new Date(account.createdAt).toLocaleDateString()}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-slate-500">
          The email address cannot be changed yet. Write to us if you need it changed.
        </p>
      </Card>
      <Card>
        <h2 className="mb-4 text-lg font-semibold">Password</h2>
        <PasswordForm />
      </Card>
      <ReferralsHint />
      <YourData role={account.role} contact={contact} />
      {account.role !== 'admin' ? (
        <Card className="mt-6">
          <h2 className="mb-4 text-lg font-semibold">Delete the account</h2>
          <DeleteAccount role={account.role} />
        </Card>
      ) : null}
    </AppLayout>
  )
}
