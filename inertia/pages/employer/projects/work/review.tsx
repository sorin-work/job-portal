import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { ReviewForm, type OpenReview } from '~/components/work_checks'

export default function TeamReview(props: OpenReview) {
  return (
    <AppLayout title={`Review: ${props.project.title}`}>
      <Link href={props.back} className="text-sm text-brand-700 hover:underline">
        Checking the work
      </Link>
      <h1 className="mb-6 text-2xl font-semibold break-words">
        Review a piece of work: {props.project.title}
      </h1>
      <ReviewForm key={`${props.review.id}-${props.revision}`} {...props} />
    </AppLayout>
  )
}
