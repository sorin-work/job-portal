import { Link, usePage } from '@inertiajs/react'
import { cx } from '~/components/ui'
import { useMay } from '~/lib/use_may'
import type { TeamRight } from '@domain/team_rights'

/** Below "Work" in the navigation; a side with one page shows no tabs. */
const tabs: Record<
  'contractor' | 'company',
  Array<{ href: string; label: string; right?: TeamRight }>
> = {
  contractor: [
    { href: '/work', label: 'Hours' },
    { href: '/work/invoices', label: 'Invoices' },
  ],
  company: [
    { href: '/employer/work', label: 'Contractors', right: 'work.view' },
    { href: '/employer/work/invoices', label: 'Invoices', right: 'invoices.issue' },
  ],
}

export default function WorkTabs(props: { side: 'contractor' | 'company' }) {
  const path = usePage().url.split('?')[0]
  const may = useMay()
  const links = tabs[props.side].filter(({ right }) => !right || may(right))
  if (links.length < 2) return null
  return (
    <nav className="mb-6 flex gap-4 border-b border-slate-200 text-sm" aria-label="Work">
      {links.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? 'page' : undefined}
          className={cx(
            'border-b-2 px-1 pb-2',
            path === href
              ? 'border-brand-600 font-medium text-brand-700'
              : 'border-transparent text-slate-600 hover:text-brand-700'
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
