import { Link } from '@inertiajs/react'
import { unreadText } from '@domain/notification_kinds'

/** At the top of every page, for whoever is signed in. */
export function Bell({ unread }: { unread: number }) {
  return (
    <Link
      href="/notifications"
      aria-label={unread ? `Notifications: ${unreadText(unread)}` : 'Notifications'}
      title="Notifications"
      className="inline-flex shrink-0 items-center gap-1 text-slate-700 hover:text-brand-700"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" />
        <path d="M10 20a2.2 2.2 0 0 0 4 0" />
      </svg>
      {unread ? (
        <span aria-hidden="true" className="rounded-full bg-red-700 px-1.5 text-xs text-white">
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Link>
  )
}
