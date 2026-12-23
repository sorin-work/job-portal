import { Link, router, usePage } from '@inertiajs/react'
import type { PageProps } from '~/types'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, cx } from '~/components/ui'
import { KEEP_ITEMS_DAYS } from '@domain/notification_kinds'

type Item = { id: number; text: string; at: string; unread: boolean }

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export default function Notifications(props: { items: Item[]; older: number | null }) {
  const { items, older } = props
  const { unread } = usePage<PageProps>().props
  const link = 'text-sm text-brand-700 underline'

  return (
    <AppLayout title="Notifications">
      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        <h1 className="mr-auto text-2xl font-semibold">Notifications</h1>
        {unread && items.length ? (
          <Button
            type="button"
            variant="link"
            onClick={() => router.post('/notifications/read', { upTo: items[0].id })}
          >
            Mark all as read
          </Button>
        ) : null}
        <Link href="/notifications/settings" className={link}>
          Choose what you get by email
        </Link>
      </div>
      {items.length ? (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <ul className="divide-y divide-slate-100">
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/notifications/${item.id}`}
                  className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-slate-50"
                >
                  <span
                    className={cx(
                      'min-w-0 flex-1 basis-64 break-words',
                      item.unread ? 'font-semibold text-slate-900' : 'text-slate-700'
                    )}
                  >
                    {item.unread ? (
                      <span className="mr-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-800">
                        New
                      </span>
                    ) : null}{' '}
                    {item.text}
                  </span>
                  <time dateTime={item.at} className="text-xs text-slate-500">
                    {when(item.at)}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <Card>
          <p className="text-sm text-slate-700">
            Nothing here. When something happens that concerns you, you find it on this page.
          </p>
        </Card>
      )}
      {older ? (
        <p className="mt-4">
          <Link href={`/notifications?before=${older}`} className={link}>
            Older
          </Link>
        </p>
      ) : null}
      <p className="mt-6 text-xs text-slate-500">
        What does not hold any more, such as a talk that was moved, disappears by itself. Everything
        else goes after {KEEP_ITEMS_DAYS} days.
      </p>
    </AppLayout>
  )
}
