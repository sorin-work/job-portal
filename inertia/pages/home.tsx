import { Head } from '@inertiajs/react'

export default function Home() {
  return (
    <>
      <Head title="Jobs" />
      <main className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="text-3xl font-semibold">job-portal</h1>
        <p className="mt-2 text-slate-600">Job adverts will be listed here.</p>
      </main>
    </>
  )
}
