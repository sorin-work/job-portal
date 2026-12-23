import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import CvReviewForm from '~/components/cv_review_form'
import { Button, Card, Field } from '~/components/ui'
import type { CvReview } from '@domain/cv_import'

type Props = {
  maxBytes: number
  current: { id: number } | null
  review: CvReview | null
}

function Upload({ maxBytes }: { maxBytes: number }) {
  const form = useForm<{ archive: File | null }>({ archive: null })
  const megabytes = maxBytes / 1024 / 1024
  const tooLarge = (form.data.archive?.size ?? 0) > maxBytes
  const error = tooLarge
    ? `This file is larger than ${megabytes} MB. At LinkedIn, tick only the four parts named above.`
    : form.errors.archive

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/profile/linkedin', { forceFormData: true, preserveScroll: true })
  }

  return (
    <Card className="space-y-4 text-sm">
      <h2 className="text-lg font-semibold">1. Ask LinkedIn for your data</h2>
      <ol className="list-decimal space-y-1 pl-6">
        <li>At LinkedIn, open Settings &amp; Privacy, then Data privacy.</li>
        <li>Choose Download your data (also called Get a copy of your data).</li>
        <li>
          Tick only <strong>Profile</strong>, <strong>Positions</strong>, <strong>Education</strong>{' '}
          and <strong>Skills</strong>, and ask for the archive.
        </li>
        <li>LinkedIn sends you an email with the file, usually within minutes.</li>
      </ol>
      <h2 className="text-lg font-semibold">2. Upload the ZIP file here</h2>
      <p>
        We open four files in it: Profile.csv (only headline, summary and location), Positions.csv,
        Education.csv and Skills.csv. If you downloaded everything, your messages, connections and
        contacts are in the file as well: we never open those. The ZIP file is not kept.{' '}
        <a href="/privacy" className="text-brand-700 underline">
          Privacy
        </a>
      </p>
      <form onSubmit={submit} className="space-y-3">
        <Field
          label="ZIP file from LinkedIn"
          name="archive"
          error={error}
          hint={`Up to ${megabytes} MB, as you downloaded it.`}
        >
          <input
            id="archive"
            name="archive"
            type="file"
            accept="application/zip,.zip"
            className="block text-sm"
            aria-invalid={!!error}
            aria-describedby={error ? 'archive-error' : undefined}
            onChange={(e) => form.setData('archive', e.target.files?.[0] ?? null)}
          />
        </Field>
        <Button disabled={!form.data.archive || tooLarge || form.processing}>
          {form.processing ? 'Reading…' : 'Show me the suggestions'}
        </Button>
      </form>
    </Card>
  )
}

export default function LinkedInImportPage({ maxBytes, current, review }: Props) {
  return (
    <AppLayout title="Suggestions from LinkedIn">
      <p className="mb-2 text-sm">
        <Link href="/profile" className="text-brand-700 hover:underline">
          Back to your profile
        </Link>
      </p>
      <h1 className="mb-6 text-2xl font-semibold">Suggestions from LinkedIn</h1>
      {review && current ? (
        <CvReviewForm key={current.id} id={current.id} review={review} source="linkedin" />
      ) : (
        <Upload maxBytes={maxBytes} />
      )}
    </AppLayout>
  )
}
