import { cx } from '~/components/ui'

const styles: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-700',
  published: 'bg-green-100 text-green-800',
  closed: 'bg-amber-100 text-amber-800',
  expired: 'bg-slate-200 text-slate-600',
  new: 'bg-brand-100 text-brand-800',
  reviewing: 'bg-amber-100 text-amber-800',
  interview: 'bg-purple-100 text-purple-800',
  offer: 'bg-teal-100 text-teal-800',
  hired: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800',
  withdrawn: 'bg-slate-200 text-slate-600',
  pending: 'bg-amber-100 text-amber-800',
  accepted: 'bg-green-100 text-green-800',
  declined: 'bg-slate-200 text-slate-600',
  ended: 'bg-slate-200 text-slate-600',
  submitted: 'bg-amber-100 text-amber-800',
  returned: 'bg-red-100 text-red-800',
  approved: 'bg-green-100 text-green-800',
  upcoming: 'bg-slate-100 text-slate-700',
  active: 'bg-green-100 text-green-800',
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
