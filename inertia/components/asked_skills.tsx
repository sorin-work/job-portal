import { Link } from '@inertiajs/react'
import { Card } from '~/components/ui'
import type { OftenAsked, AskedSkill, TestHint } from '@domain/asked_skills'
import { isFromSite } from '@domain/embedded_jobs'
import { hasMarkedSkills } from '@domain/matching'

export type AskedSkillWithTest = AskedSkill & { test: (TestHint & { id: number }) | null }
export type AdvertToReturnTo = { title: string; company: string; path: string }
/** Null when there are too few saved adverts to say something. */
export type OftenAskedSkills =
  { emptyProfile: true } | ({ emptyProfile: false } & OftenAsked) | null

const link = 'text-brand-700 underline'

const years = (count: number) => `${count} ${count === 1 ? 'year' : 'years'}`

/** So that the way back leads to the advert, as somebody from the company's own site too. */
const backTo = (jobId: number, url: string) =>
  `?advert=${jobId}${isFromSite(url) ? '&via=site' : ''}`

/** The profile, with a link back to the advert on it. */
export const profilePath = (jobId: number, url: string) => `/profile${backTo(jobId, url)}`

const skillPath = (slug: string, from = '') => `/profile/asked-skills/${slug}${from}`

function testText(test: TestHint) {
  switch (test.state) {
    case 'running':
      return ['You have started the skill test.', 'Go on with it'] as const
    case 'not_shown':
      return ['You passed the skill test, and only you see that.', 'Show it to companies'] as const
    case 'not_on_profile':
      return ['You passed the skill test. It counts once the skill is in your profile.'] as const
    case 'open':
      return [
        `There is a skill test for it, ${test.questions} questions in ${test.minutes} minutes.`,
        'Look at the test',
      ] as const
    case 'again':
      return ['You can take the skill test again.', 'Look at the test'] as const
    case 'later': {
      const day = new Date(test.from).toLocaleDateString()
      return [`You can take the skill test again from ${day}.`] as const
    }
  }
}

function TestLine({ skill }: { skill: AskedSkillWithTest }) {
  const { test } = skill
  if (!test) return null
  const [text, action] = testText(test)
  return (
    <span className="block text-slate-600">
      {text}{' '}
      {action ? (
        <Link
          href={`/skill-tests/${test.id}`}
          className={link}
          aria-label={`${action}: ${skill.name}`}
        >
          {action}
        </Link>
      ) : null}
    </span>
  )
}

function yearsText(skill: AskedSkillWithTest) {
  const asked = `The advert asks for ${years(skill.minYears!)}, `
  if (skill.years === null) return `${asked}your profile does not say how long.`
  if (skill.years === 0) return `${asked}your profile says less than one.`
  return `${asked}your profile says ${skill.years}.`
}

/**
 * On an advert, for the candidate looking at it: what it asks for next to what
 * the profile says. Without a number, and with nothing that stops anybody.
 */
export function AskedSkillsCard(props: {
  asked: AskedSkillWithTest[] | null
  jobId: number
  url: string
}) {
  const { asked } = props
  if (!asked) return null
  const marked = hasMarkedSkills(asked)
  const from = backTo(props.jobId, props.url)
  const groups = [
    ['In your profile', asked.filter((skill) => skill.standing === 'shown')],
    ['In your profile, more years asked for', asked.filter((s) => s.standing === 'years')],
    ['Not in your profile', asked.filter((skill) => skill.standing === 'not_in_profile')],
  ] as const
  return (
    <Card>
      <h2 className="font-semibold">Skills this job asks for</h2>
      {groups.map(([title, skills]) =>
        skills.length ? (
          <section key={title} className="mt-3">
            <h3 className="text-sm font-semibold text-slate-700">{title}</h3>
            <ul className="mt-1 space-y-2 text-sm text-slate-800">
              {skills.map((skill) => (
                <li key={skill.slug} className="break-words">
                  {skill.name}
                  {marked && !skill.required ? ' (nice to have)' : ''}
                  {skill.standing === 'not_in_profile' && skill.minYears
                    ? `, ${years(skill.minYears)} asked for`
                    : ''}
                  {skill.tested ? ', skill test passed' : ''}
                  {skill.standing === 'not_in_profile' ? (
                    <>
                      {' '}
                      <Link
                        href={skillPath(skill.slug, from)}
                        className={link}
                        aria-label={`Add ${skill.name} to your profile`}
                      >
                        Add it
                      </Link>
                    </>
                  ) : null}
                  {skill.standing === 'years' ? (
                    <span className="block text-slate-600">
                      {yearsText(skill)}{' '}
                      <Link
                        href={skillPath(skill.slug, from)}
                        className={link}
                        aria-label={`Change the years of ${skill.name}`}
                      >
                        {skill.years === null ? 'Add the years' : 'Change the years'}
                      </Link>
                    </span>
                  ) : null}
                  <TestLine skill={skill} />
                </li>
              ))}
            </ul>
          </section>
        ) : null
      )}
      <p className="mt-4 text-xs text-slate-500">
        You can apply whatever this list says. It comes from your profile as it is today, and only
        you see it.
      </p>
    </Card>
  )
}

/** On the page of saved adverts. */
export function OftenAskedCard({ often }: { often: OftenAskedSkills }) {
  if (!often) return null
  if (often.emptyProfile) {
    return (
      <Card>
        <p className="text-sm text-slate-700">
          Add three or four skills to your profile, and you see here which others your saved jobs
          often ask for.{' '}
          <Link href="/profile" className={link}>
            Add skills
          </Link>
        </p>
      </Card>
    )
  }
  if (!often.skills.length) return null
  return (
    <Card>
      <h2 className="font-semibold">Often asked for and not in your profile</h2>
      <ul className="mt-2 space-y-1 text-sm text-slate-800">
        {often.skills.map((skill) => (
          <li key={skill.slug} className="break-words">
            {skill.name}, in {skill.adverts} of {often.adverts} saved jobs{' '}
            <Link
              href={skillPath(skill.slug)}
              className={link}
              aria-label={`Add ${skill.name} to your profile`}
            >
              Add it
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">
        Counted over your saved jobs that are open and have tags, whether the skill is required or
        nice to have. Up to three skills that at least two of them name. Only you see this.
      </p>
    </Card>
  )
}

/** On the profile, for somebody who came from an advert. */
export function BackToAdvert({ advert }: { advert: AdvertToReturnTo | null }) {
  if (!advert) return null
  return (
    <p className="mb-4 text-sm">
      <Link href={advert.path} className={link}>
        Back to {advert.title} at {advert.company}
      </Link>
    </p>
  )
}
