import { Link, usePage } from '@inertiajs/react'
import { cx } from '~/components/ui'

const links = [
  { href: '/admin/reports', label: 'Reports' },
  { href: '/admin/companies', label: 'Companies' },
  { href: '/admin/users', label: 'Accounts' },
  { href: '/admin/llm', label: 'AI models' },
  { href: '/admin/score-checks', label: 'Score checks' },
  { href: '/admin/interviews', label: 'Interviews' },
  { href: '/admin/skill-tests', label: 'Skill tests' },
  { href: '/admin/usage', label: 'AI usage' },
  { href: '/admin/audit', label: 'Audit log' },
  { href: '/admin/house', label: 'Our own company' },
  { href: '/admin/background', label: 'Background' },
  { href: '/admin/money', label: 'Money' },
]

export default function AdminNav() {
  const { url } = usePage()
  return (
    <nav className="mb-6 flex flex-wrap gap-x-3 gap-y-2 border-b border-slate-200 text-sm">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={cx(
            '-mb-px border-b-2 px-1 pb-2',
            url.startsWith(link.href)
              ? 'border-brand-600 font-medium text-brand-700'
              : 'border-transparent text-slate-600'
          )}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  )
}
