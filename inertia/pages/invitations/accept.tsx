import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'

type Props = {
  token: string
  company: { name: string }
  role: string
  email: string
  hasAccount: boolean
  signedIn: boolean
  problem: string | null
}

export default function AcceptInvitation(props: Props) {
  const form = useForm({ fullName: '', password: '', passwordConfirmation: '' })
  const action = `/invitations/${encodeURIComponent(props.token)}`

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(action)
  }

  return (
    <AppLayout title={`Join ${props.company.name}`}>
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-2xl font-semibold">Join {props.company.name}</h1>
        <Card>
          {props.problem ? (
            <Alert kind="error">{props.problem}</Alert>
          ) : props.hasAccount && !props.signedIn ? (
            <p className="text-sm text-slate-700">
              {props.email} already has an account.{' '}
              <Link
                href={`/login?next=${encodeURIComponent(action)}`}
                className="text-brand-700 underline"
              >
                Sign in
              </Link>{' '}
              to accept the invitation.
            </p>
          ) : props.hasAccount ? (
            <form onSubmit={submit} className="space-y-4">
              <p className="text-sm text-slate-700">
                Join the team as {props.email}. Your role will be: {props.role}.
              </p>
              <Button disabled={form.processing}>Accept the invitation</Button>
            </form>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <p className="text-sm text-slate-700">
                Create an account for <strong>{props.email}</strong> to accept. Your role will be:{' '}
                {props.role}.
              </p>
              <Field label="Full name" name="fullName" error={form.errors.fullName}>
                <TextInput
                  name="fullName"
                  value={form.data.fullName}
                  onChange={(e) => form.setData('fullName', e.target.value)}
                  required
                />
              </Field>
              <Field label="Password" name="password" error={form.errors.password}>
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
                label="Repeat password"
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
              <Button disabled={form.processing} className="w-full">
                Create account and join
              </Button>
            </form>
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
