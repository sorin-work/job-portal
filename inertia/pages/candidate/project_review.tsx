import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { ReviewForm, type OpenReview } from '~/components/work_checks'

export default function ProjectReview(props: OpenReview) {
  return (
    <AppLayout title={`Review: ${props.project.title}`}>
      <Link href={props.back} className="text-sm text-brand-700 hover:underline">
        Work in this project
      </Link>
      <h1 className="mb-6 text-2xl font-semibold break-words">
        Review a piece of work: {props.project.title}
      </h1>
      <ReviewForm key={`${props.review.id}-${props.revision}`} {...props}>
        <p className="text-sm text-slate-700">
          Reviewing is work. If you work by the hour, enter the time for it{' '}
          <Link href="/work" className="text-brand-700 underline">
            like any other
          </Link>
          .
        </p>
      </ReviewForm>
    </AppLayout>
  )
}
