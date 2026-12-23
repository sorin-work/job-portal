import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { BackToAdvert, type AdvertToReturnTo } from '~/components/asked_skills'
import { describedBy, optionalNumber } from '~/components/profile_sections'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import { SKILL_LEVELS } from '@domain/profile'

type Props = {
  name: string
  minYears: number | null
  /** What the profile says about the skill already. */
  entry: { name: string; level: number | null; years: number | null } | null
  /** Null for somebody who came from their saved jobs. */
  advert: AdvertToReturnTo | null
}

export default function AskedSkillPage({ name, minYears, entry, advert }: Props) {
  const form = useForm({
    level: entry?.level?.toString() ?? '',
    years: entry?.years?.toString() ?? '',
  })
  // Not about a field of this form: the profile is full, or the skill was
  // added in another window.
  const refused = (form.errors as Record<string, string | undefined>).name
  const title = entry ? `${name} in your profile` : `Add ${name} to your profile`

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      level: optionalNumber(data.level),
      years: optionalNumber(data.years),
    }))
    // To the address of this page, which names the skill and the advert.
    form.post(window.location.pathname + window.location.search)
  }

  return (
    <AppLayout title={title}>
      <div className="mx-auto max-w-xl">
        {advert ? (
          <BackToAdvert advert={advert} />
        ) : (
          <p className="mb-4 text-sm">
            <Link href="/saved" className="text-brand-700 underline">
              Back to your saved jobs
            </Link>
          </p>
        )}
        <h1 className="mb-2 text-2xl font-semibold">{title}</h1>
        <p className="mb-6 text-sm text-slate-600">
          {minYears
            ? `The advert asks for ${minYears} ${minYears === 1 ? 'year' : 'years'} of it. `
            : ''}
          Employers see the skills in your profile when you apply. Your other skills are on{' '}
          <Link href="/profile" className="text-brand-700 underline">
            your profile
          </Link>
          .
        </p>
        <Card>
          <form onSubmit={submit} className="space-y-4">
            {refused ? <Alert kind="error">{refused}</Alert> : null}
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Level (optional)" name="level" error={form.errors.level}>
                <Select
                  name="level"
                  value={form.data.level}
                  onChange={(e) => form.setData('level', e.target.value)}
                  {...describedBy('level', form.errors.level)}
                >
                  <option value="">Not said</option>
                  {Object.entries(SKILL_LEVELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Years (optional)" name="years" error={form.errors.years}>
                <TextInput
                  name="years"
                  inputMode="numeric"
                  value={form.data.years}
                  onChange={(e) => form.setData('years', e.target.value)}
                  {...describedBy('years', form.errors.years)}
                />
              </Field>
            </div>
            <Button disabled={form.processing}>
              {entry ? 'Save and go back' : 'Add it and go back'}
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
