import { Link } from '@inertiajs/react'
import { cx } from '~/components/ui'

export function PlanLink() {
  return (
    <Link href="/employer/billing" className="hover:underline">
      Plan
    </Link>
  )
}

/** How much of a limit is used. More than all of it is possible after a smaller plan. */
export function LimitBar(props: { label: string; used: number; limit: number | null }) {
  const { label, used, limit } = props
  const full = limit !== null && used >= limit
  const percent = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, (used / limit) * 100)
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span>{label}</span>
        <span className="font-medium whitespace-nowrap">
          {used.toLocaleString('en-US')}
          {limit === null ? ', no limit' : ` of ${limit.toLocaleString('en-US')}`}
        </span>
      </div>
      {limit === null ? null : (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          className="h-2 overflow-hidden rounded-full bg-slate-200"
        >
          <div
            className={cx(
              'h-full',
              full ? 'bg-red-600' : percent >= 80 ? 'bg-amber-500' : 'bg-brand-600'
            )}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  )
}
