import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { BackToAdvert, type AdvertToReturnTo } from '~/components/asked_skills'
import CvImportStart from '~/components/cv_import_start'
import ProfileSections from '~/components/profile_sections'
import { Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import type { StructuredProfile } from '@domain/profile'
import { WorkPreferencesForm } from '~/components/work_preferences'
import type { PreferenceAnswers } from '@domain/availability'
import { TimeChoiceCard } from '~/components/adjustments'
import type { MoreTime } from '@domain/adjustments'
import { GeneralInterviewsLink } from '~/components/general_attachments'
import ProfileSourcesCard, { type Sources } from '~/components/profile_sources'
import PracticeLink from '~/components/practice_link'
import SkillTestsCard, { type SkillTestInfo } from '~/components/skill_tests_card'
import IdentityCard, { type Identity } from '~/components/identity_card'

type Props = {
  timeChoice: MoreTime
  profile: { fullName: string; headline: string; location: string; phone: string; summary: string }
  cv: { name: string; size: number; uploadedAt: string | null; url: string } | null
  cvImport: { available: boolean; status: 'reading' | 'asking' | 'ready' | 'failed' | null }
  structured: StructuredProfile
  skillSuggestions: string[]
  preferences: { openToWork: boolean; answers: PreferenceAnswers | null }
  identity: Identity | null
  inTalentPool: boolean
  generalInterviews: { valid: string[]; running: boolean } | null
  skillTests: SkillTestInfo[]
  sources: Sources
  practice: boolean
  advert: AdvertToReturnTo | null
}

function CvImportBox({ available, status }: Props['cvImport']) {
  const waiting = status === 'ready'
  const running = status === 'reading' || status === 'asking'
  if (!available && !waiting) return null
  return (
    <div className="mb-6 rounded-md border border-brand-100 bg-brand-50 p-4 text-sm text-slate-800">
      {waiting || running ? (
        <p>
          {waiting ? 'Suggestions from your CV are waiting for you. ' : 'Your CV is being read. '}
          <Link href="/profile/cv-import" className="font-medium text-brand-700 underline">
            {waiting ? 'Look at them' : 'See how far it is'}
          </Link>
        </p>
      ) : (
        <CvImportStart label="Fill in my profile from this CV" />
      )}
    </div>
  )
}

function CvCard(props: { cv: Props['cv']; cvImport: Props['cvImport'] }) {
  const upload = useForm<{ cv: File | null }>({ cv: null })

  function submit(event: FormEvent) {
    event.preventDefault()
    upload.post('/profile/cv', {
      forceFormData: true,
      preserveScroll: true,
      onSuccess: () => upload.reset(),
    })
  }

  return (
    <Card className="mt-6">
      <h2 className="mb-2 text-lg font-semibold">CV</h2>
      {props.cv ? (
        <p className="mb-4 text-sm text-slate-700">
          <a href={props.cv.url} className="text-brand-700 underline">
            {props.cv.name}
          </a>{' '}
          ({Math.round(props.cv.size / 1024)} KB
          {props.cv.uploadedAt
            ? `, uploaded ${new Date(props.cv.uploadedAt).toLocaleDateString()}`
            : ''}
          )
          <button
            type="button"
            className="ml-3 text-red-700 hover:underline"
            onClick={() => {
              if (confirm('Remove the CV from your profile?'))
                router.delete('/profile/cv', { preserveScroll: true })
            }}
          >
            Remove
          </button>
        </p>
      ) : (
        <p className="mb-4 text-sm text-slate-600">
          No CV yet. You can also upload one when you apply.
        </p>
      )}
      {props.cv ? <CvImportBox {...props.cvImport} /> : null}
      <form onSubmit={submit} className="space-y-3">
        <Field
          label={props.cv ? 'Replace with another file' : 'Upload a CV'}
          name="cv"
          error={upload.errors.cv}
          hint="PDF only, up to 5 MB."
        >
          <input
            id="cv"
            name="cv"
            type="file"
            accept="application/pdf,.pdf"
            className="block text-sm"
            onChange={(e) => upload.setData('cv', e.target.files?.[0] ?? null)}
          />
        </Field>
        <Button variant="secondary" disabled={!upload.data.cv || upload.processing}>
          Upload
        </Button>
      </form>
    </Card>
  )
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
      <BackToAdvert advert={props.advert} />
      <h1 className="mb-2 text-2xl font-semibold">Your profile</h1>
      <p className="mb-6 text-sm text-slate-600">
        {props.inTalentPool
          ? 'Employers see this when you apply. You are also in the talent pool, where companies see parts of it without your name. '
          : 'Employers see this when you apply, and only then. Companies cannot find you by it unless you let them. '}
        <Link href="/profile/visibility" className="text-brand-700 underline">
          {props.inTalentPool ? 'What they see, and how to stop it' : 'Let companies find you'}
        </Link>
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
      <CvCard cv={props.cv} cvImport={props.cvImport} />
      <ProfileSourcesCard sources={props.sources} links={props.structured.links ?? []} />
      <ProfileSections profile={props.structured} suggestions={props.skillSuggestions} />
      <SkillTestsCard tests={props.skillTests} />
      <WorkPreferencesForm preferences={props.preferences} />
      <GeneralInterviewsLink interviews={props.generalInterviews} />
      <PracticeLink offered={props.practice} />
      <TimeChoiceCard standing={props.timeChoice} />
      <IdentityCard identity={props.identity} />
    </AppLayout>
  )
}
