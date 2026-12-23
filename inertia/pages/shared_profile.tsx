import { Head } from '@inertiajs/react'
import SharedProfileView from '~/components/shared_profile'
import type { SharedProfile } from '@domain/shared_profile'

/**
 * Without the navigation of the site: it is the same page for everybody, signed
 * in or not. The way out is a plain link, which loads the next page anew.
 */
export default function SharedProfilePage({ page }: { page: SharedProfile | null }) {
  return (
    <div className="min-h-screen print:min-h-0">
      <Head title={page?.name ?? 'Shared profile'} />
      <main className="mx-auto w-full max-w-2xl px-4 py-8 print:p-0">
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm print:border-0 print:p-0 print:shadow-none">
          {page ? <SharedProfileView page={page} /> : <Nothing />}
        </div>
        <p className="mt-6 text-center text-xs text-slate-500 print:hidden">
          <a href="/" className="hover:underline">
            job-portal
          </a>
        </p>
      </main>
    </div>
  )
}

function Nothing() {
  return (
    <div className="py-8 text-center">
      <h1 className="text-2xl font-semibold">There is nothing at this address</h1>
      <p className="mt-2 text-sm text-slate-600">
        Links to a profile end after a while, and sometimes a part of the address gets lost on the
        way. If somebody sent it to you, ask them for a new one.
      </p>
    </div>
  )
}
