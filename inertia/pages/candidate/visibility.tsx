import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { MeaningChoice, type MeaningChoiceData } from '~/components/meaning'
import TalentProfile from '~/components/talent_profile'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import { COUNTRY_CODES, countryName } from '@domain/countries'
import type { CompanyVisibility, PublicCandidate } from '@domain/talent'

type Props = {
  visibleSince: string | null
  problem: string | null
  settings: { country: string; showEmployers: boolean; showInterviews: boolean }
  preview: PublicCandidate
  companies: CompanyVisibility[]
  meaning: MeaningChoiceData
}

const countries = COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) =>
  a.name.localeCompare(b.name)
)

function SwitchCard(props: { visibleSince: string | null; problem: string | null }) {
  const form = useForm({ confirm: false })

  if (props.visibleSince) {
    return (
      <Card>
        <h2 className="text-lg font-semibold">Companies can find you</h2>
        <p className="mt-1 text-sm text-slate-700">
          On since {new Date(props.visibleSince).toLocaleDateString()}. When you switch it off,
          companies stop finding you at once and every request that waits for your answer ends.
          Contact details you have already shared stay with those companies until you delete your
          account.
        </p>
        <Button
          type="button"
          variant="secondary"
          className="mt-4"
          onClick={() => router.post('/profile/visibility/off', {}, { preserveScroll: true })}
        >
          Switch it off
        </Button>
      </Card>
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/profile/visibility/on', {
      preserveScroll: true,
      onSuccess: () => form.reset(),
    })
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Companies cannot find you</h2>
      {props.problem ? (
        <p className="mt-1 text-sm text-slate-700">
          {props.problem}{' '}
          <Link href="/profile" className="text-brand-700 underline">
            Go to your profile
          </Link>
        </p>
      ) : (
        <form onSubmit={submit} className="mt-2 space-y-4">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="confirm"
              className="mt-0.5"
              checked={form.data.confirm}
              onChange={(e) => form.setData('confirm', e.target.checked)}
              aria-describedby={form.errors.confirm ? 'confirm-error' : undefined}
            />
            <span>
              I have read the preview. Every company with an open advert may see this, and what I
              change on my profile later, until I switch it off.
            </span>
          </label>
          {form.errors.confirm ? (
            <p id="confirm-error" className="text-sm text-red-700">
              {form.errors.confirm}
            </p>
          ) : null}
          <Button disabled={form.processing}>Let companies find me</Button>
        </form>
      )}
    </Card>
  )
}

function SettingsForm(props: { settings: Props['settings'] }) {
  const form = useForm(props.settings)

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      country: data.country || undefined,
      showEmployers: data.showEmployers,
      showInterviews: data.showInterviews,
    }))
    form.put('/profile/visibility', { preserveScroll: true })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field
        label="Country"
        name="country"
        error={form.errors.country}
        hint="The city on your profile is not shown."
      >
        <Select
          name="country"
          className="md:w-72"
          value={form.data.country}
          onChange={(e) => form.setData('country', e.target.value)}
        >
          <option value="">Do not show</option>
          {countries.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </Select>
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="showEmployers"
          className="mt-0.5"
          checked={form.data.showEmployers}
          onChange={(e) => form.setData('showEmployers', e.target.checked)}
        />
        <span>
          Show where I worked
          <span className="block text-slate-600">
            The name of a small company, together with a job title, is often enough to work out who
            you are.
          </span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="showInterviews"
          className="mt-0.5"
          checked={form.data.showInterviews}
          onChange={(e) => form.setData('showInterviews', e.target.checked)}
        />
        <span>
          Show that I have a valid general interview
          <span className="block text-slate-600">
            Only that there is one and its field. Not when you took it, what you wrote or any score.
          </span>
        </span>
      </label>
      <Button variant="secondary" disabled={form.processing || !form.isDirty}>
        Save and update the preview
      </Button>
    </form>
  )
}

function Companies(props: { companies: CompanyVisibility[] }) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  function choose(company: string, hidden: boolean, onSuccess?: () => void) {
    router.put(
      '/profile/visibility/companies',
      { name: company, hidden },
      {
        preserveScroll: true,
        onStart: () => setBusy(true),
        onFinish: () => setBusy(false),
        onSuccess: () => {
          setError(undefined)
          onSuccess?.()
        },
        onError: (errors) => setError(errors.name ?? 'That did not work. Please try again.'),
      }
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    choose(name, true, () => setName(''))
  }

  return (
    <Card className="mt-6">
      <h2 className="text-lg font-semibold">Companies you hide from</h2>
      <p className="mt-1 text-sm text-slate-600">
        They do not find you and are not told that you hide. The companies you worked for are here
        from the start. We compare names: capitals and endings such as GmbH or Ltd do not matter,
        and hiding from "Acme" also hides you from "Acme Germany".
      </p>
      {props.companies.length > 0 ? (
        <ul className="mt-3 divide-y divide-slate-100">
          {props.companies.map((company) => (
            <li key={company.key} className="flex items-center justify-between gap-4 py-2 text-sm">
              <span className="min-w-0 break-words">
                <span className={company.hidden ? 'font-medium' : ''}>{company.name}</span>{' '}
                <span className="text-slate-500">
                  {company.hidden ? 'cannot see you' : 'can see you'}
                  {company.worked ? ', from your experience' : ''}
                </span>
              </span>
              <button
                type="button"
                disabled={busy}
                aria-label={
                  company.hidden ? `Stop hiding from ${company.name}` : `Hide from ${company.name}`
                }
                className="shrink-0 text-brand-700 hover:underline disabled:opacity-60"
                onClick={() => choose(company.name, !company.hidden)}
              >
                {company.hidden ? 'Stop hiding' : 'Hide'}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-600">You do not hide from any company.</p>
      )}
      <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field label="Another company" name="name" error={error}>
            <TextInput
              name="name"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>
        </div>
        <Button variant="secondary" disabled={busy || !name.trim()}>
          Hide from it
        </Button>
      </form>
      <p className="mt-3 text-xs text-slate-500">
        Nobody checks that a company here is who it says it is, so this cannot stop somebody who
        signs up under another name.
      </p>
    </Card>
  )
}

export default function Visibility(props: Props) {
  return (
    <AppLayout title="What companies see">
      <Link href="/profile" className="text-sm text-brand-700 hover:underline">
        Your profile
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">Let companies find you</h1>
      <p className="mb-6 text-sm text-slate-600">
        This is off unless you switch it on. Companies with an open advert can then search for
        people like you, compare the skills and years below with an advert, and ask you to talk or
        to apply. They learn who you are only if you say yes.
      </p>

      <SwitchCard visibleSince={props.visibleSince} problem={props.problem} />

      <Card className="mt-6">
        <h2 className="text-lg font-semibold">What a company sees</h2>
        <p className="mt-1 mb-4 text-sm text-slate-600">
          All of it, taken from your profile as it is now. Not shown: your name, email, phone, CV,
          city, education and the months of your jobs.
        </p>
        <div className="rounded-md border border-dashed border-slate-300 p-4">
          <TalentProfile candidate={props.preview} />
        </div>
        <div className="my-4">
          <Alert kind="info">
            We take out your name, your city and what looks like an email address, a phone number or
            a link, and write [removed]. That does not catch everything. Read the text as somebody
            who wants to know who you are, and change{' '}
            <Link href="/profile" className="underline">
              your profile
            </Link>{' '}
            if it gives you away. A company you applied to may recognise you in any case.
          </Alert>
        </div>
        <SettingsForm key={JSON.stringify(props.settings)} settings={props.settings} />
      </Card>

      <Companies companies={props.companies} />
      <MeaningChoice choice={props.meaning} />
    </AppLayout>
  )
}
