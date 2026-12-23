import { Link, router, useForm, usePage } from '@inertiajs/react'
import type { PageProps } from '~/types'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select, TextArea } from '~/components/ui'
import { ClientLine, ClientNote, HouseMark } from '~/components/house'
import { AskedSkillsCard, profilePath, type AskedSkillWithTest } from '~/components/asked_skills'
import { YourMatch } from '~/components/match_summary'
import { ReferralCard, type AdvertReferral } from '~/components/referrals'
import SkillList from '~/components/skill_list'
import type { JobSkill, Match } from '@domain/matching'
import { REPORT_REASONS } from '@domain/reports'
import { useState, type FormEvent } from 'react'
import JobCard, { postedAgo, type JobCardData } from '~/components/job_card'
import { applyPath } from '@domain/embedded_jobs'
import { jobFacts } from '@domain/job_options'

type Props = {
  job: JobCardData & {
    descriptionHtml: string
    status: string
    hidden: boolean
    hiddenReason: string | null
    isOpen: boolean
    asksIdentity: boolean
    expiresAt: string | null
    saved: boolean
    applicationId: number | null
    skills: JobSkill[]
    /** Only for a candidate, and only about themselves. */
    match: Match | null
    /** The same, skill by skill. Null after applying and for an empty profile. */
    asked: AskedSkillWithTest[] | null
    similar: JobCardData[]
    company: JobCardData['company'] & {
      website: string | null
      about: string | null
      location: string | null
    }
  }
  referral: AdvertReferral | null
}

function ReportForm(props: { path: string }) {
  const [open, setOpen] = useState(false)
  const form = useForm({ reason: 'scam', details: '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`${props.path}/report`, {
      preserveScroll: true,
      onSuccess: () => {
        form.reset()
        setOpen(false)
      },
    })
  }

  if (!open) {
    return (
      <button
        type="button"
        className="text-xs text-slate-500 hover:underline"
        onClick={() => setOpen(true)}
      >
        Report this advert
      </button>
    )
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="What is wrong?" name="reason" error={form.errors.reason}>
        <Select
          name="reason"
          value={form.data.reason}
          onChange={(e) => form.setData('reason', e.target.value)}
        >
          {Object.entries(REPORT_REASONS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Details (optional)" name="details" error={form.errors.details}>
        <TextArea
          name="details"
          rows={3}
          value={form.data.details}
          onChange={(e) => form.setData('details', e.target.value)}
        />
      </Field>
      <div className="flex gap-3">
        <Button variant="secondary" disabled={form.processing}>
          Send report
        </Button>
        <Button type="button" variant="link" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default function JobShow({ job, referral }: Props) {
  const { url, props } = usePage<PageProps>()
  const { user } = props
  return (
    <AppLayout title={`${job.title} at ${job.company.name}`}>
      {job.hidden ? (
        <div className="mb-4">
          <Alert kind="error">
            A moderator hid this advert{job.hiddenReason ? `: ${job.hiddenReason}` : '.'} Only your
            company can see it.
          </Alert>
        </div>
      ) : job.status === 'draft' ? (
        <div className="mb-4">
          <Alert kind="info">This is a preview of a draft. Only your company can see it.</Alert>
        </div>
      ) : !job.isOpen ? (
        <div className="mb-4">
          <Alert kind="info">This advert is closed and does not take applications any more.</Alert>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <div className="md:col-span-2">
          <h1 className="text-3xl font-semibold">{job.title}</h1>
          <Link
            href={`/companies/${job.company.slug}`}
            className="mt-1 inline-block text-slate-700 hover:underline"
          >
            {job.company.name}
          </Link>
          <HouseMark company={job.company} />
          <ClientLine client={job.client} />
          <p className="mt-2 text-sm text-slate-600">{jobFacts(job).join(' · ')}</p>
          {job.salary ? <p className="mt-1 font-medium">{job.salary}</p> : null}

          <div
            className="prose-job mt-6 space-y-3 text-slate-800"
            dangerouslySetInnerHTML={{ __html: job.descriptionHtml }}
          />

          <SkillList skills={job.skills} />

          {job.similar.length > 0 ? (
            <section className="mt-10">
              <h2 className="mb-3 text-lg font-semibold">Similar adverts</h2>
              <div className="space-y-3">
                {job.similar.map((other) => (
                  <JobCard key={other.id} job={other} />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="space-y-4">
          <Card>
            {job.applicationId ? (
              <Link
                href={`/applications/${job.applicationId}`}
                className="mb-3 block rounded-md border border-green-300 bg-green-50 px-4 py-2 text-center text-sm font-medium text-green-900"
              >
                You applied. See your application
              </Link>
            ) : job.isOpen ? (
              user?.role === 'employer' || user?.role === 'admin' ? null : (
                <Link
                  href={applyPath(job.path, url)}
                  className="mb-3 block rounded-md bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand-700"
                >
                  Apply now
                </Link>
              )
            ) : null}
            {job.asksIdentity && job.isOpen ? (
              <p className="mb-3 text-sm text-slate-600">
                {job.company.name} would like applicants to have their identity verified. You can
                apply without it.
              </p>
            ) : null}
            {user?.role === 'candidate' && job.isOpen ? (
              <button
                type="button"
                className="mb-3 block w-full rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
                aria-pressed={job.saved}
                onClick={() =>
                  job.saved
                    ? router.delete(`${job.path}/save`, { preserveScroll: true })
                    : router.post(`${job.path}/save`, {}, { preserveScroll: true })
                }
              >
                {job.saved ? 'Saved' : 'Save for later'}
              </button>
            ) : null}
            <p className="text-sm text-slate-600">Posted {postedAgo(job.publishedAt)}</p>
            {job.isOpen && job.expiresAt ? (
              <p className="text-sm text-slate-600">
                Open until {new Date(job.expiresAt).toLocaleDateString()}
              </p>
            ) : null}
          </Card>
          <ReferralCard referral={referral} path={job.path} company={job.company.name} />
          <AskedSkillsCard asked={job.asked} jobId={job.id} url={url} />
          {/* Without tags there is nothing the candidate could do about it. */}
          {job.match && job.skills.length > 0 ? (
            <Card>
              <YourMatch
                match={job.match}
                skillsAbove={job.asked !== null}
                applied={job.applicationId !== null}
                profileHref={profilePath(job.id, url)}
              />
            </Card>
          ) : null}
          <Card>
            <h2 className="font-semibold">
              <Link href={`/companies/${job.company.slug}`} className="hover:underline">
                {job.company.name}
              </Link>
            </h2>
            <ClientNote company={job.company.name} client={job.client} />
            {job.company.location ? (
              <p className="text-sm text-slate-600">{job.company.location}</p>
            ) : null}
            {job.company.about ? (
              <p className="mt-2 text-sm whitespace-pre-line text-slate-700">{job.company.about}</p>
            ) : null}
            {job.company.website ? (
              <a
                href={job.company.website}
                rel="nofollow noopener"
                target="_blank"
                className="mt-2 inline-block text-sm text-brand-700 hover:underline"
              >
                Website
              </a>
            ) : null}
          </Card>
          {user && job.status !== 'draft' ? (
            <Card>
              <ReportForm path={job.path} />
            </Card>
          ) : null}
        </aside>
      </div>
    </AppLayout>
  )
}
