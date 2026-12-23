import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import SharedProfileView from '~/components/shared_profile'
import { Button, Card, Field, TextInput } from '~/components/ui'
import { calendarDate } from '@domain/availability'
import {
  SHARE_LIMITS,
  SHARE_NAMES,
  SHARE_PARTS,
  dayAfter,
  firstWord,
  lastDay,
  sharedProfile,
  tidyLine,
  type ShareChoice,
  type ShareName,
  type SharePart,
  type ShareableFacts,
} from '@domain/shared_profile'

type Props = {
  /** Null for a new one. */
  share: { id: number; name: string; line: string | null; endsOn: string } | null
  shows: ShareChoice
  facts: ShareableFacts
}

const PARTS = Object.keys(SHARE_PARTS) as SharePart[]

/** Why ticking something changes nothing on the page. */
function nothingToShow(part: SharePart, facts: ShareableFacts): string | null {
  switch (part) {
    case 'headline':
      return facts.headline ? null : 'You have none.'
    case 'skills':
      return facts.skills.length ? null : 'You have none on your profile.'
    case 'experience':
      return facts.experiences.length ? null : 'You have none on your profile.'
    case 'descriptions':
      return facts.experiences.some((job) => job.description) ? null : 'You wrote none.'
    case 'education':
      return facts.educations.length ? null : 'You have none on your profile.'
    case 'availability':
      return facts.availability
        ? null
        : 'Shown while your work preferences say that you are open to work.'
    case 'tests':
      return facts.tests.length ? null : 'Shown when you passed one and let companies see it.'
    case 'identity':
      return facts.identity
        ? null
        : 'Shown while a check stands that found the name of your profile on your document.'
    case 'links':
      return facts.links.length ? null : 'Shown when you connected GitHub to your profile.'
  }
}

const HINTS: Partial<Record<SharePart, string>> = {
  availability:
    'When you can start, hours, kind of work and time zone. Not your minimum pay or work permits.',
  experience: 'With the names of your employers.',
  links: 'It can lead to your name, also if you leave that out here.',
}

export default function ProfileShareForm({ share, shows, facts }: Props) {
  const today = calendarDate()
  const form = useForm({
    name: share?.name ?? '',
    shows,
    line: share?.line ?? '',
    endsOn: share?.endsOn ?? dayAfter(today, SHARE_LIMITS.usualDays),
  })
  // The server names some fields as it gets them.
  const errors = form.errors as Record<string, string | undefined>
  const choice = form.data.shows

  // The same function that makes the page, with what the form says now.
  const page = sharedProfile({
    facts,
    choice,
    line: tidyLine(form.data.line),
    endsOn: form.data.endsOn || today,
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      name: data.name,
      shownName: data.shows.name,
      parts: PARTS.filter((part) => data.shows[part]),
      line: data.line || undefined,
      endsOn: data.endsOn,
    }))
    if (share) form.put(`/profile/shared/${share.id}`)
    else form.post('/profile/shared')
  }

  return (
    <AppLayout title={share ? 'Change a link' : 'New link to your profile'} wide>
      <Link href="/profile/shared" className="text-sm text-brand-700 hover:underline">
        Links to your profile
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">
        {share ? 'Change a link' : 'New link to your profile'}
      </h1>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <form onSubmit={submit} className="space-y-6">
            <Field
              label="Name of the link"
              name="name"
              error={errors.name}
              hint="Only you see it, for example: for the agency."
            >
              <TextInput
                name="name"
                value={form.data.name}
                maxLength={SHARE_LIMITS.name}
                onChange={(e) => form.setData('name', e.target.value)}
                required
              />
            </Field>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-700">Your name</legend>
              <div className="space-y-2 text-sm">
                {(Object.keys(SHARE_NAMES) as ShareName[]).map((name) => (
                  <label key={name} className="flex items-start gap-2">
                    <input
                      type="radio"
                      name="shownName"
                      className="mt-1"
                      checked={choice.name === name}
                      onChange={() => form.setData('shows', { ...choice, name })}
                    />
                    <span className="min-w-0 break-words">
                      {SHARE_NAMES[name]}
                      {name === 'none' ? '' : ': '}
                      {name === 'full' ? facts.fullName : ''}
                      {name === 'first' ? firstWord(facts.fullName) : ''}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-700">What it shows</legend>
              <div className="space-y-3 text-sm">
                {PARTS.map((part) => {
                  const missing = nothingToShow(part, facts)
                  const inside = part === 'descriptions'
                  return (
                    <label
                      key={part}
                      className={`flex items-start gap-2 ${inside ? 'ml-6' : ''} ${inside && !choice.experience ? 'text-slate-400' : ''}`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={choice[part]}
                        disabled={inside && !choice.experience}
                        onChange={(e) =>
                          form.setData('shows', { ...choice, [part]: e.target.checked })
                        }
                      />
                      <span>
                        {SHARE_PARTS[part]}
                        {missing || HINTS[part] ? (
                          <span className="block text-xs text-slate-500">
                            {missing ?? HINTS[part]}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  )
                })}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Email addresses, phone numbers and links in your texts are replaced by [removed], as
                far as we recognise them. So is your name if you do not show it whole. Look at the
                preview.
              </p>
            </fieldset>

            <Field
              label="A line of your own (optional)"
              name="line"
              error={errors.line}
              hint="The place for an email address or a phone number, if you want to be contacted. Everybody with the link reads it. No web addresses."
            >
              <TextInput
                name="line"
                value={form.data.line}
                maxLength={SHARE_LIMITS.line}
                onChange={(e) => form.setData('line', e.target.value)}
              />
            </Field>

            <Field
              label="Last day"
              name="endsOn"
              error={errors.endsOn}
              hint={`${SHARE_LIMITS.maxDays} days from today at most. It ends at midnight UTC, and you can end it or move the day at any time before.`}
            >
              <TextInput
                name="endsOn"
                type="date"
                min={today}
                max={lastDay(today)}
                value={form.data.endsOn}
                onChange={(e) => form.setData('endsOn', e.target.value)}
                required
              />
            </Field>

            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Ending the link closes the page. It does not take back what somebody printed, copied
              or took a picture of before.
            </p>

            <Button disabled={form.processing}>{share ? 'Save' : 'Make the link'}</Button>
          </form>
        </Card>
        <section aria-labelledby="preview" className="min-w-0">
          <h2 id="preview" className="mb-2 text-sm font-medium text-slate-700">
            What somebody with the link sees
          </h2>
          <Card>
            <SharedProfileView page={page} preview />
          </Card>
        </section>
      </div>
    </AppLayout>
  )
}
