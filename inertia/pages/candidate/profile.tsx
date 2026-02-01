import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextArea, TextInput } from '~/components/ui'

type Props = {
  profile: { fullName: string; headline: string; location: string; phone: string; summary: string }
}

export default function ProfilePage(props: Props) {
  const form = useForm(props.profile)

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      fullName: data.fullName,
      headline: data.headline || undefined,
      location: data.location || undefined,
      phone: data.phone || undefined,
      summary: data.summary || undefined,
    }))
    form.put('/profile', { preserveScroll: true })
  }

  return (
    <AppLayout title="Your profile">
      <h1 className="mb-2 text-2xl font-semibold">Your profile</h1>
      <p className="mb-6 text-sm text-slate-600">
        Employers see this when you apply, and only then. It is not public.
      </p>
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Full name" name="fullName" error={form.errors.fullName}>
            <TextInput
              name="fullName"
              value={form.data.fullName}
              onChange={(e) => form.setData('fullName', e.target.value)}
              required
            />
          </Field>
          <Field
            label="Headline"
            name="headline"
            error={form.errors.headline}
            hint="For example: Frontend developer, 5 years of React"
          >
            <TextInput
              name="headline"
              value={form.data.headline}
              onChange={(e) => form.setData('headline', e.target.value)}
            />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Location" name="location" error={form.errors.location}>
              <TextInput
                name="location"
                value={form.data.location}
                onChange={(e) => form.setData('location', e.target.value)}
              />
            </Field>
            <Field label="Phone" name="phone" error={form.errors.phone}>
              <TextInput
                name="phone"
                type="tel"
                value={form.data.phone}
                onChange={(e) => form.setData('phone', e.target.value)}
              />
            </Field>
          </div>
          <Field label="About you" name="summary" error={form.errors.summary}>
            <TextArea
              name="summary"
              rows={6}
              value={form.data.summary}
              onChange={(e) => form.setData('summary', e.target.value)}
            />
          </Field>
          <Button disabled={form.processing}>Save profile</Button>
        </form>
      </Card>
    </AppLayout>
  )
}
