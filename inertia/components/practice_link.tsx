import { Link } from '@inertiajs/react'

/** The way to the practice interview, in one line. Nothing where there is none. */
export default function PracticeLink({ offered }: { offered: boolean }) {
  if (!offered) return null
  return (
    <p className="my-6 text-sm text-slate-700">
      Never answered a machine before?{' '}
      <Link href="/practice-interview" className="text-brand-700 underline hover:no-underline">
        Take a practice interview
      </Link>
      : three questions, and no company learns of it.
    </p>
  )
}
