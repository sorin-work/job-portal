import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import { Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import { TEAM_MAIL, TEAM_MAIL_KEYS, type TeamMail } from '@domain/house'

type Company = {
  name: string
  slug: string
  website: string | null
  location: string | null
  about: string | null
}

type Props = { company: Company | null; mail: TeamMail[] }

function SetUp() {
  const form = useForm({ name: '', website: '', location: '', about: '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      name: data.name,
      website: data.website || undefined,
      location: data.location || undefined,
      about: data.about || undefined,
    }))
    form.post('/admin/house')
  }

  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">Set up our own company</h2>
      <p className="mb-4 text-sm text-slate-600">
        For adverts of whoever runs this site, or of a client without an account here. Every admin
        then works on them and on their applicants like an owner of the company. There is one such
        company, and it stays.
      </p>
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Name"
          name="name"
          error={form.errors.name}
          hint="The name visitors know this site by. They see it on the adverts, with a mark."
        >
          <TextInput
            name="name"
            value={form.data.name}
            onChange={(e) => form.setData('name', e.target.value)}
            required
          />
        </Field>
        <Field label="Website" name="website" error={form.errors.website}>
          <TextInput
            name="website"
            type="url"
            placeholder="https://"
            value={form.data.website}
            onChange={(e) => form.setData('website', e.target.value)}
          />
        </Field>
        <Field label="Location" name="location" error={form.errors.location}>
          <TextInput
            name="location"
            value={form.data.location}
            onChange={(e) => form.setData('location', e.target.value)}
          />
        </Field>
        <Field label="About" name="about" error={form.errors.about}>
          <TextArea
            name="about"
            rows={5}
            value={form.data.about}
            onChange={(e) => form.setData('about', e.target.value)}
          />
        </Field>
        <Button disabled={form.processing}>Set up the company</Button>
      </form>
    </Card>
  )
}

function Summary({ company }: { company: Company }) {
  const link = 'text-brand-700 underline'
  return (
    <Card>
      <h2 className="text-lg font-semibold">{company.name}</h2>
      <p className="text-sm text-slate-600">
        {[company.location, company.website].filter(Boolean).join(' · ')}
      </p>
      {company.about ? (
        <p className="mt-2 text-sm whitespace-pre-line text-slate-800">{company.about}</p>
      ) : null}
      <p className="mt-4 flex flex-wrap gap-4 text-sm">
        <Link href="/employer" className={link}>
          Adverts and applicants
        </Link>
        <Link href="/employer/company" className={link}>
          Edit the profile, invite colleagues
        </Link>
        <Link href={`/companies/${company.slug}`} className={link}>
          See the public page
        </Link>
      </p>
    </Card>
  )
}

function MailChoices(props: { mail: TeamMail[] }) {
  const form = useForm({ topics: props.mail })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put('/admin/house/mail', { preserveScroll: true })
  }

  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">Your part in it</h2>
      <p className="mb-4 text-sm text-slate-600">
        Which news about these adverts concerns you. What you leave out is not at your bell either.
        Other admins choose for themselves. If nobody is left for a kind, it goes to all admins, so
        that nothing waits unseen. How the rest arrives, at once or as a daily summary, is{' '}
        <Link href="/notifications/settings" className="text-brand-700 underline">
          a choice of its own
        </Link>
        .
      </p>
      <form onSubmit={submit} className="space-y-3">
        <fieldset className="space-y-2">
          <legend className="sr-only">Tell me about</legend>
          {TEAM_MAIL_KEYS.map((topic) => (
            <label key={topic} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={form.data.topics.includes(topic)}
                onChange={(e) =>
                  form.setData(
                    'topics',
                    TEAM_MAIL_KEYS.filter((key) =>
                      key === topic ? e.target.checked : form.data.topics.includes(key)
                    )
                  )
                }
              />
              {TEAM_MAIL[topic]}
            </label>
          ))}
        </fieldset>
        <Button disabled={form.processing}>Save</Button>
      </form>
    </Card>
  )
}

export default function AdminHouse({ company, mail }: Props) {
  return (
    <AppLayout title="Our own company" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      <div className="max-w-2xl space-y-6">
        {company ? (
          <>
            <Summary company={company} />
            <MailChoices mail={mail} />
          </>
        ) : (
          <SetUp />
        )}
      </div>
    </AppLayout>
  )
}
