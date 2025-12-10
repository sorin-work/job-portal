import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextInput } from '~/components/ui'

export default function ResetPassword(props: { token: string }) {
  const form = useForm({ token: props.token, password: '', passwordConfirmation: '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/reset-password', { onFinish: () => form.reset('password', 'passwordConfirmation') })
  }

  return (
    <AppLayout title="Choose a new password">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-2xl font-semibold">Choose a new password</h1>
        <Card>
          <form onSubmit={submit} className="space-y-4">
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
              Save the new password
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
