import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextInput } from '~/components/ui'

export default function ForgotPassword() {
  const form = useForm({ email: '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/forgot-password')
  }

  return (
    <AppLayout title="Forgot password">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-2xl font-semibold">Forgot your password?</h1>
        <Card>
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-slate-600">
              Enter the address you signed up with and we will email you a link.
            </p>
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
            <Button disabled={form.processing} className="w-full">
              Send the link
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
