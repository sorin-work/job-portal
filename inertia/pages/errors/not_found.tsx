import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'

export default function NotFound() {
  return (
    <AppLayout title="Not found">
      <div className="py-16 text-center">
        <h1 className="text-2xl font-semibold">Page not found</h1>
        <p className="mt-2 text-slate-600">
          The page does not exist, or the advert was taken down.
        </p>
        <Link href="/jobs" className="mt-4 inline-block text-brand-700 hover:underline">
          Browse open jobs
        </Link>
      </div>
    </AppLayout>
  )
}
