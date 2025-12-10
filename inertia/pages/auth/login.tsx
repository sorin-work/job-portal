import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextInput } from '~/components/ui'

export default function Login() {
  const next =
    typeof window === 'undefined'
      ? ''
      : (new URLSearchParams(window.location.search).get('next') ?? '')
  const form = useForm({ email: '', password: '', next })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/login', { onFinish: () => form.reset('password') })
  }

  return (
    <AppLayout title="Sign in">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
        <Card>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Email" name="email" error={form.errors.email}>
              <TextInput
                name="email"
                type="email"
                autoComplete="email"
                value={form.data.email}
                onChange={(e) => form.setData('email', e.target.value)}
                required
              />
            </Field>
            <Field label="Password" name="password" error={form.errors.password}>
              <TextInput
                name="password"
                type="password"
                autoComplete="current-password"
                value={form.data.password}
                onChange={(e) => form.setData('password', e.target.value)}
                required
              />
            </Field>
            <Button disabled={form.processing} className="w-full">
              Sign in
            </Button>
            <p className="text-center text-sm">
              <Link href="/forgot-password" className="text-brand-700 hover:underline">
                Forgot your password?
              </Link>
            </p>
          </form>
        </Card>
        <p className="mt-4 text-center text-sm text-slate-600">
          No account yet?{' '}
          <Link href="/register" className="text-brand-700 hover:underline">
            Create one
          </Link>
        </p>
      </div>
    </AppLayout>
  )
}
