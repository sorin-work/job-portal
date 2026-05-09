import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextInput } from '~/components/ui'

type Props = {
  account: { email: string; fullName: string; role: string; createdAt: string }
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

export default function AccountSettings({ account }: Props) {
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
    </AppLayout>
  )
}
