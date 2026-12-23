import { Link, router, usePoll } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import CvReviewForm from '~/components/cv_review_form'
import { Alert, Button, Card } from '~/components/ui'
import type { CvReview } from '@domain/cv_import'

type Props = {
  available: boolean
  current: {
    id: number
    status: 'reading' | 'asking' | 'ready' | 'failed'
    inLine: boolean
    error: string | null
  } | null
  review: CvReview | null
}

function Working({ inLine }: { inLine: boolean }) {
  usePoll(2000, { only: ['current', 'review'] })
  return (
    <Card>
      <div role="status" className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-brand-100 border-t-brand-600"
        />
        <div className="space-y-1 text-sm text-slate-700">
          <p className="font-medium text-slate-900">
            {inLine ? 'Waiting for its turn…' : 'Reading your public repositories…'}
          </p>
          <p>This usually takes a few seconds, and up to a minute with many repositories.</p>
        </div>
      </div>
    </Card>
  )
}

function Connect({ again }: { again: boolean }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-3 text-sm">
      <p>
        GitHub asks you to sign in there and to allow this site to see what is public anyway. We ask
        for no other right: private repositories stay private, and we can change nothing.
      </p>
      <p>
        We read which account it is, the website on it, and the names, dates and languages of up to
        100 public repositories that belong to the account itself. We do not read your code, name or
        email. Forks do not count. Repositories of organisations are not read, so add what you did
        there yourself.
      </p>
      <p>
        We read this once and then end the access. To bring it up to date later, connect again.{' '}
        <a href="/privacy" className="text-brand-700 underline">
          Privacy
        </a>
      </p>
      <Button
        type="button"
        disabled={busy}
        onClick={() =>
          router.post(
            '/profile/github/connect',
            {},
            { onStart: () => setBusy(true), onFinish: () => setBusy(false) }
          )
        }
      >
        {again ? 'Connect again' : 'Connect GitHub'}
      </Button>
    </div>
  )
}

export default function GithubImportPage({ available, current, review }: Props) {
  const running = current?.status === 'reading' || current?.status === 'asking'
  return (
    <AppLayout title="Suggestions from GitHub">
      <p className="mb-2 text-sm">
        <Link href="/profile" className="text-brand-700 hover:underline">
          Back to your profile
        </Link>
      </p>
      <h1 className="mb-6 text-2xl font-semibold">Suggestions from GitHub</h1>
      {running ? (
        <Working inLine={current.inLine} />
      ) : review && current ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            The languages are counted by GitHub. That says nothing about how well you know them or
            for how long, so level and years are empty for you to fill in.
          </p>
          <CvReviewForm key={current.id} id={current.id} review={review} source="github" />
        </div>
      ) : (
        <Card className="space-y-4">
          {current?.error ? (
            <Alert kind="error">
              <p>{current.error}</p>
              <p className="mt-1">Your profile is as it was.</p>
            </Alert>
          ) : null}
          {available ? <Connect again={!!current} /> : null}
        </Card>
      )}
    </AppLayout>
  )
}
