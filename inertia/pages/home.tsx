import { Link, router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import JobCard, { type JobCardData } from '~/components/job_card'
import { Button, TextInput } from '~/components/ui'
import { searchHref } from '~/components/search_filters'

type Props = {
  latest: JobCardData[]
  tags: Array<{ name: string; slug: string }>
  openJobs: number
}

export default function Home(props: Props) {
  const [q, setQ] = useState('')
  const [location, setLocation] = useState('')

  function submit(event: FormEvent) {
    event.preventDefault()
    router.get(searchHref({ q, location }))
  }

  return (
    <AppLayout title="Find a job">
      <section className="py-6">
        <h1 className="text-3xl font-semibold">Find your next job</h1>
        <p className="mt-2 text-slate-600">
          {props.openJobs} open adverts from companies hiring now.
        </p>
        <form onSubmit={submit} className="mt-6 grid gap-3 md:grid-cols-5" role="search">
          <label className="sr-only" htmlFor="q">
            Keywords
          </label>
          <TextInput
            name="q"
            type="search"
            className="md:col-span-2"
            placeholder="Job title, skill or word"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <label className="sr-only" htmlFor="location">
            Location
          </label>
          <TextInput
            name="location"
            className="md:col-span-2"
            placeholder="City or country"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
          <Button>Search</Button>
        </form>
        {props.tags.length > 0 ? (
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">
            {props.tags.map((tag) => (
              <li key={tag.slug}>
                <Link
                  href={`/jobs?tag=${tag.slug}`}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1 hover:border-brand-600"
                >
                  {tag.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="mt-6">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-xl font-semibold">Latest adverts</h2>
          <Link href="/jobs" className="text-sm text-brand-700 hover:underline">
            All jobs
          </Link>
        </div>
        <div className="space-y-4">
          {props.latest.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      </section>

      <section className="mt-10 rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="font-semibold">Hiring?</h2>
        <p className="mt-1 text-sm text-slate-600">
          Post adverts, ask screening questions and keep track of applicants with your team.
        </p>
        <Link
          href="/register?as=employer"
          className="mt-3 inline-block text-sm font-medium text-brand-700 hover:underline"
        >
          Create an employer account
        </Link>
      </section>
    </AppLayout>
  )
}
