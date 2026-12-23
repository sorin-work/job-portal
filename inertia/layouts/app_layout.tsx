import { Head, Link, router, usePage } from '@inertiajs/react'
import type { ReactNode } from 'react'
import type { PageProps } from '~/types'
import { Bell } from '~/components/bell'
import { HouseBar } from '~/components/house'
import { Alert } from '~/components/ui'
import { useMay } from '~/lib/use_may'
import type { TeamRight } from '@domain/team_rights'

function NavLink(props: { href: string; children: ReactNode; exact?: boolean }) {
  const { url } = usePage()
  const path = url.split('?')[0]
  const active = props.exact
    ? path === props.href
    : path === props.href || path.startsWith(props.href + '/')
  return (
    <Link
      href={props.href}
      className={active ? 'font-medium text-brand-700' : 'text-slate-700 hover:text-brand-700'}
    >
      {props.children}
    </Link>
  )
}

/** Next to the dashboard, each with the right its page needs. */
const EMPLOYER_NAV: Array<[href: string, label: string, right: TeamRight]> = [
  ['/employer/jobs', 'Adverts', 'adverts.view'],
  ['/employer/talent', 'Talent', 'pool.use'],
  ['/employer/projects', 'Projects', 'projects.manage'],
  ['/employer/work', 'Work', 'work.view'],
  ['/employer/company', 'Company', 'area.open'],
  ['/employer/activity', 'Activity', 'reports.view'],
]

export default function AppLayout(props: { title?: string; children: ReactNode; wide?: boolean }) {
  const { user, flash, companyNotice, openReports, workingFor, unread } = usePage<PageProps>().props
  const may = useMay()

  return (
    <div className="flex min-h-screen flex-col">
      {props.title ? <Head title={props.title} /> : null}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to the content
      </a>
      <header className="border-b border-slate-200 bg-white print:hidden">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm">
          <Link href="/" className="mr-4 text-base font-semibold text-slate-900">
            job-portal
          </Link>
          <NavLink href="/jobs">Jobs</NavLink>
          {user?.role === 'candidate' ? (
            <>
              <NavLink href="/for-you">For you</NavLink>
              <NavLink href="/applications">Applications</NavLink>
              <NavLink href="/work">Work</NavLink>
              <NavLink href="/saved">Saved</NavLink>
              <NavLink href="/alerts">Alerts</NavLink>
              <NavLink href="/contact-requests">Requests</NavLink>
              <NavLink href="/profile">Profile</NavLink>
            </>
          ) : null}
          {user?.role === 'admin' ? (
            <NavLink href="/admin">
              Moderation
              {openReports > 0 ? (
                <span className="ml-1 rounded-full bg-red-600 px-1.5 text-xs text-white">
                  {openReports}
                </span>
              ) : null}
            </NavLink>
          ) : null}
          {user?.role === 'admin' && !workingFor ? (
            <NavLink href="/employer">Our adverts</NavLink>
          ) : null}
          {user?.role === 'employer' || workingFor ? (
            <>
              <NavLink href="/employer" exact>
                Dashboard
              </NavLink>
              {EMPLOYER_NAV.filter(([, , right]) => may(right)).map(([href, label]) => (
                <NavLink key={href} href={href}>
                  {label}
                </NavLink>
              ))}
            </>
          ) : null}
          <div className="flex w-full items-center gap-4 border-t border-slate-100 pt-2 sm:ml-auto sm:w-auto sm:border-0 sm:pt-0">
            {user ? (
              <>
                <Bell unread={unread} />
                <Link href="/account" className="truncate text-slate-500 hover:text-brand-700">
                  {user.fullName}
                </Link>
                <button
                  type="button"
                  className="text-slate-700 hover:text-brand-700"
                  onClick={() => router.post('/logout')}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <NavLink href="/login">Sign in</NavLink>
                <Link
                  href="/register"
                  className="rounded-md bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700"
                >
                  Create account
                </Link>
              </>
            )}
          </div>
        </nav>
        {workingFor ? <HouseBar name={workingFor.name} /> : null}
      </header>
      <main
        className={(props.wide ? 'max-w-6xl' : 'max-w-4xl') + ' mx-auto w-full flex-1 px-4 py-8'}
      >
        <div className="mb-6 space-y-3 empty:hidden" aria-live="polite">
          {user && !user.emailVerified ? (
            <Alert kind="info">
              Please confirm your email address.{' '}
              <Link href="/verify-email" className="font-medium underline">
                Resend the link
              </Link>
            </Alert>
          ) : null}
          {companyNotice ? <Alert kind="error">{companyNotice}</Alert> : null}
          {flash.success ? <Alert kind="success">{flash.success}</Alert> : null}
          {flash.error ? <Alert kind="error">{flash.error}</Alert> : null}
        </div>
        {props.children}
      </main>
      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500 print:hidden">
        job-portal ·{' '}
        <Link href="/privacy" className="hover:underline">
          Privacy
        </Link>
      </footer>
    </div>
  )
}
