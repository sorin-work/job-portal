import type { ReactNode } from 'react'
import { Link } from '@inertiajs/react'
import { EducationText, ExperienceText } from '~/components/profile_copy'
import { OutsideLink } from '~/components/profile_links'
import { formatCalendarDate } from '@domain/availability'
import { MONTH_NAMES, formatSkillDetail } from '@domain/profile'
import type { SharedProfile } from '@domain/shared_profile'

/** "May 2026" for "2026-05". */
function wholeMonth(month: string) {
  const [year, number] = month.split('-').map(Number)
  return `${MONTH_NAMES[number - 1]} ${year}`
}

/**
 * The page behind a link, and the preview of it in the form. Both get what
 * `sharedProfile` returned and show it here, so they cannot differ.
 */
export default function SharedProfileView(props: { page: SharedProfile; preview?: boolean }) {
  const { page, preview } = props
  const { tests, identity, links } = page.checked
  const Name = preview ? 'h3' : 'h1'
  const Title = preview ? 'h4' : 'h2'
  const Part = preview ? 'h5' : 'h3'
  const says =
    page.skills.length + page.experiences.length + page.educations.length + page.availability.length
  const part = (title: string, children: ReactNode) => (
    <section>
      <Part className="mb-2 text-sm font-semibold text-slate-700">{title}</Part>
      {children}
    </section>
  )

  return (
    <div className="space-y-6 text-slate-900">
      <div>
        <p className="text-xs text-slate-500">Shared through job-portal</p>
        <Name className="text-2xl font-semibold break-words">{page.name ?? 'A candidate'}</Name>
        {page.headline ? (
          <p className="text-lg break-words text-slate-700">{page.headline}</p>
        ) : null}
        {page.line ? (
          <p className="mt-3 border-l-4 border-slate-300 pl-3 text-sm break-words">
            <span className="block text-xs text-slate-500">Written by them for this page</span>
            {page.line}
          </p>
        ) : null}
      </div>

      {tests.length || identity || links.length ? (
        <section className="rounded-md border border-green-300 bg-green-50 p-4 text-sm print:bg-white">
          <Title className="mb-2 font-semibold text-green-900">Checked by job-portal</Title>
          <ul className="space-y-3">
            {identity ? (
              <li className="break-inside-avoid">
                <span className="font-medium">
                  Identity checked in {wholeMonth(identity.month)}
                </span>
                <span className="block text-slate-700">
                  {identity.nameShown
                    ? 'A document in this name and a face that fits it. '
                    : 'A document in their full name, which is not on this page, and a face that fits it. '}
                  It does not say who sent you the link.
                </span>
              </li>
            ) : null}
            {tests.map((test) => (
              <li key={test.name} className="break-inside-avoid">
                <span className="font-medium">
                  Skill test passed: {test.name}, {wholeMonth(test.month)}
                </span>
                <span className="block text-slate-700">
                  A timed multiple-choice test on this site, taken without supervision.
                </span>
              </li>
            ))}
            {links.map((link) => (
              <li key={link.url} className="break-inside-avoid">
                <OutsideLink url={link.url} />
                <span className="block text-slate-700">
                  They signed in to this GitHub account in {wholeMonth(link.confirmed)}. That does
                  not say who wrote the code there.
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {says ? (
        <section className="space-y-5">
          <div>
            <Title className="font-semibold">What they say about themself</Title>
            <p className="text-sm text-slate-600">
              In their own words. job-portal has not checked it.
            </p>
          </div>
          {page.skills.length
            ? part(
                'Skills',
                <ul className="flex flex-wrap gap-2 text-sm">
                  {page.skills.map((skill, index) => {
                    const detail = formatSkillDetail(skill)
                    return (
                      <li
                        key={index}
                        className="rounded bg-slate-100 px-2 py-1 break-words print:border print:border-slate-300"
                      >
                        {skill.name}
                        {detail ? <span className="text-slate-600"> ({detail})</span> : null}
                      </li>
                    )
                  })}
                </ul>
              )
            : null}
          {page.experiences.length
            ? part(
                'Experience',
                <ul className="space-y-4">
                  {page.experiences.map((job, index) => (
                    <li key={index} className="break-inside-avoid">
                      <ExperienceText job={job} />
                    </li>
                  ))}
                </ul>
              )
            : null}
          {page.educations.length
            ? part(
                'Education',
                <ul className="space-y-3">
                  {page.educations.map((study, index) => (
                    <li key={index} className="break-inside-avoid">
                      <EducationText study={study} />
                    </li>
                  ))}
                </ul>
              )
            : null}
          {page.availability.length
            ? part(
                'Availability',
                <dl className="space-y-1 text-sm">
                  {page.availability.map((row) => (
                    <div key={row.label} className="flex flex-wrap gap-x-2">
                      <dt className="text-slate-600">{row.label}:</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )
            : null}
        </section>
      ) : null}

      <div className="space-y-1 border-t border-slate-200 pt-4 text-xs text-slate-600">
        <p>
          The person this is about made this page with their account on job-portal and chose what is
          on it. The link works until {formatCalendarDate(page.endsOn)} at the latest. They can
          change or end it before.
        </p>
        <p className="hidden print:block">
          This is a copy on paper. The page may say something else by now, or be gone.
        </p>
        <p className="print:hidden">
          We count how often a page is opened and do not note who opens it.{' '}
          {preview ? (
            'Privacy'
          ) : (
            <Link href="/privacy" className="underline">
              Privacy
            </Link>
          )}
        </p>
      </div>
    </div>
  )
}
