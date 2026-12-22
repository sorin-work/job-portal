import { Link, usePoll } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import CvImportStart from '~/components/cv_import_start'
import CvReviewForm from '~/components/cv_review_form'
import { Alert, Card } from '~/components/ui'
import type { CvReview } from '@domain/cv_import'

type Props = {
  cvName: string | null
  current: {
    id: number
    status: 'reading' | 'asking' | 'ready' | 'failed'
    inLine: boolean
    error: string | null
    retryable: boolean
    cut: boolean
  } | null
  review: CvReview | null
}

function Working({ status, inLine }: { status: 'reading' | 'asking'; inLine: boolean }) {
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
            {inLine
              ? 'Waiting for its turn…'
              : status === 'reading'
                ? 'Taking the text out of your CV…'
                : 'The AI model is reading…'}
          </p>
          <p>
            This can take a minute, with some models several. You can leave this page; the
            suggestions wait for you on your profile.
          </p>
        </div>
      </div>
    </Card>
  )
}

export default function CvImportPage({ cvName, current, review }: Props) {
  const running = current?.status === 'reading' || current?.status === 'asking'
  return (
    <AppLayout title="Fill in your profile from your CV">
      <p className="mb-2 text-sm">
        <Link href="/profile" className="text-brand-700 hover:underline">
          Back to your profile
        </Link>
      </p>
      <h1 className="mb-2 text-2xl font-semibold">Fill in your profile from your CV</h1>
      {cvName ? <p className="mb-6 text-sm break-words text-slate-600">{cvName}</p> : null}

      {running ? (
        <Working status={current.status as 'reading' | 'asking'} inLine={current.inLine} />
      ) : review && current ? (
        <CvReviewForm key={current.id} id={current.id} review={review} cut={current.cut} />
      ) : (
        <Card className="space-y-4">
          {current?.error ? (
            <Alert kind="error">
              <p>{current.error}</p>
              <p className="mt-1">Your profile is as it was.</p>
            </Alert>
          ) : null}
          {!cvName ? (
            <p className="text-sm">
              There is no CV on your profile yet.{' '}
              <Link href="/profile" className="text-brand-700 underline">
                Upload one first
              </Link>
              .
            </p>
          ) : current && !current.retryable ? (
            <Link href="/profile" className="text-sm text-brand-700 underline">
              Upload another file, or fill in your profile by hand
            </Link>
          ) : (
            <CvImportStart label={current ? 'Try again' : 'Read my CV'} />
          )}
        </Card>
      )}
    </AppLayout>
  )
}
