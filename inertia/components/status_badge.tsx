import { cx } from '~/components/ui'

const styles: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-700',
  published: 'bg-green-100 text-green-800',
  closed: 'bg-amber-100 text-amber-800',
  expired: 'bg-slate-200 text-slate-600',
}

export default function StatusBadge(props: { status: string; label?: string }) {
  return (
    <span
      className={cx(
        'inline-block rounded-full px-2 py-0.5 text-xs font-medium',
        styles[props.status] ?? 'bg-slate-100 text-slate-700'
      )}
    >
      {props.label ?? props.status}
    </span>
  )
}
