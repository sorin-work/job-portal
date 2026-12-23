import { Link } from '@inertiajs/react'

/** The way to one's links, in one line on the profile. */
export default function SharedProfileLink() {
  return (
    <p className="my-6 text-sm text-slate-700">
      Want to show your profile to somebody who is not on this site?{' '}
      <Link href="/profile/shared" className="text-brand-700 underline hover:no-underline">
        Make a link to share
      </Link>
      . You choose what it shows and when it ends.
    </p>
  )
}
