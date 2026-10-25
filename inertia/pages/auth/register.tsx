import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextInput, cx } from '~/components/ui'

type AccountType = 'candidate' | 'employer'

export default function Register(props: { accountType: AccountType }) {
  const form = useForm({
    accountType: props.accountType,
    fullName: '',
    email: '',
    password: '',
    passwordConfirmation: '',
    companyName: '',
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/register', { onFinish: () => form.reset('password', 'passwordConfirmation') })
  }

  const option = (value: AccountType, title: string, text: string) => (
    <label
      className={cx(
        'flex cursor-pointer flex-col rounded-md border p-3 text-sm',
        form.data.accountType === value ? 'border-brand-600 bg-brand-50' : 'border-slate-300'
      )}
    >
      <span className="flex items-center gap-2 font-medium">
        <input
          type="radio"
          name="accountType"
          aria-describedby={`account-${value}-text`}
          value={value}
          checked={form.data.accountType === value}
          onChange={() => form.setData('accountType', value)}
        />
        {title}
      </span>
      <span id={`account-${value}-text`} className="mt-1 text-slate-600">
        {text}
      </span>
    </label>
  )

  return (
    <AppLayout title="Create account">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-2xl font-semibold">Create an account</h1>
        <Card>
          <form onSubmit={submit} className="space-y-4">
            <fieldset className="grid grid-cols-2 gap-3">
              <legend className="mb-2 text-sm font-medium text-slate-700">I am</legend>
              {option('candidate', 'Looking for work', 'Search jobs and apply.')}
              {option('employer', 'Hiring', 'Post adverts and review applicants.')}
            </fieldset>
            <Field label="Full name" name="fullName" error={form.errors.fullName}>
              <TextInput
                name="fullName"
                autoComplete="name"
                value={form.data.fullName}
                onChange={(e) => form.setData('fullName', e.target.value)}
                required
              />
            </Field>
            {form.data.accountType === 'employer' ? (
              <Field
                label="Company name"
                name="companyName"
                error={form.errors.companyName}
                hint="You can invite colleagues once the account exists."
              >
                <TextInput
                  name="companyName"
                  autoComplete="organization"
                  value={form.data.companyName}
                  onChange={(e) => form.setData('companyName', e.target.value)}
                  required
                />
              </Field>
            ) : null}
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
            <Field
              label="Password"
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
              Create account
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
