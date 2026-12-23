import { Link } from '@inertiajs/react'

/** In the line of links above the applicants of an advert. */
export function AdvertQuestionsLink({ jobId, open }: { jobId: number; open: number }) {
  return (
    <>
      ·{' '}
      <Link href={`/employer/jobs/${jobId}/questions`} className="text-brand-700 hover:underline">
        Questions{open > 0 ? ` (${open} open)` : ''}
      </Link>{' '}
    </>
  )
}
