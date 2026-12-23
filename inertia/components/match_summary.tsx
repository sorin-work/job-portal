import { Link } from '@inertiajs/react'
import { formatDuration } from '@domain/profile'
import { SENIORITIES } from '@domain/job_options'
import type { Match, MatchReason } from '@domain/matching'

const GROUPS = { required: 'required skills', nice: 'nice-to-have skills', any: 'skills' } as const

function yearsText(years: number) {
  return years === 0 ? 'less than a year' : `${years} ${years === 1 ? 'year' : 'years'}`
}

/**
 * Both read the same reasons. To candidates a skill is "not in your profile":
 * whether they have it is not for this page to say.
 */
type Reader = 'candidate' | 'company'

function reasonText(reason: MatchReason, reader: Reader) {
  switch (reason.type) {
    case 'skills': {
      const count = `${reason.matched} of ${reason.total} ${GROUPS[reason.group]}`
      if (!reason.missing.length) return count
      const names = reason.missing.join(', ')
      return reader === 'candidate'
        ? `${count}, not in your profile: ${names}`
        : `${count}, missing ${names}`
    }
    case 'skill_years':
      return `${reason.skill}: ${
        reason.years === null ? 'years not given' : yearsText(reason.years)
      }, ${reason.minYears} asked for`
    case 'tests':
      return `passed the skill test in ${reason.skills.join(', ')}`
    case 'experience': {
      if (reason.months === null) return 'years of experience not given'
      // Only full years are known of somebody from the talent pool.
      const time = reason.months === 0 ? 'less than a year' : formatDuration(reason.months)
      const text = `${time} of experience`
      return reason.months >= reason.askedYears * 12
        ? text
        : `${text}, ${reason.askedYears} years expected for ${SENIORITIES[reason.seniority]}`
    }
    case 'remote':
      return 'remote work'
    case 'near':
      return `in ${reason.place}, where you live`
  }
}

/** The score and its reasons in one line, for lists. */
export function MatchLine(props: { match: Match; reader?: Reader }) {
  const { match, reader = 'company' } = props
  if (!match.known) return null
  return (
    <span className="block text-sm break-words text-slate-600">
      <span className="font-medium text-slate-900">Match {match.score} of 100</span>
      {match.coverage === 'partial' ? ' (rough, some years are not given)' : ''}:{' '}
      {match.reasons.map((reason) => reasonText(reason, reader)).join(' · ')}
    </span>
  )
}

/** Which skills, on a page that lists them one by one next to this. */
const isAboutOneSkill = (reason: MatchReason) =>
  reason.type === 'skill_years' || reason.type === 'tests'

function MatchDetail(props: {
  match: Extract<Match, { known: true }>
  reader: Reader
  skillsAbove?: boolean
}) {
  const { match, reader, skillsAbove } = props
  const reasons = skillsAbove
    ? match.reasons
        .filter((reason) => !isAboutOneSkill(reason))
        .map((reason) => (reason.type === 'skills' ? { ...reason, missing: [] } : reason))
    : match.reasons
  return (
    <>
      <p className="font-medium">Match {match.score} of 100</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
        {reasons.map((reason, index) => (
          <li key={index} className="break-words first-letter:uppercase">
            {reasonText(reason, reader)}
          </li>
        ))}
      </ul>
      {match.coverage === 'partial' ? (
        <p className="mt-2 text-xs text-slate-500">
          Some years are not given. They count halfway, so this is a rough number.
        </p>
      ) : null}
    </>
  )
}

const UNKNOWN_FOR_EMPLOYER = {
  no_profile: 'The application came without skills and experience to compare.',
  no_skills: 'The profile sent with the application names no skills.',
  advert_without_skills: 'The advert has no tags to compare with.',
} as const

/** On one application, for the team. */
export function ApplicantMatch({ match }: { match: Match }) {
  return (
    <>
      <h2 className="mb-2 font-semibold">Match with the advert</h2>
      {match.known ? (
        <MatchDetail match={match} reader="company" />
      ) : (
        <p className="text-sm text-slate-700">
          Not enough information. {UNKNOWN_FOR_EMPLOYER[match.why]}
        </p>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Counted from skills, years and passed skill tests, the same way for everybody. Location, age
        and gaps are left out. A help for reading, not a decision.
      </p>
    </>
  )
}

/** On an advert, for the candidate looking at it. */
export function YourMatch(props: {
  match: Match
  /** The skills stand one by one in a card above this one. */
  skillsAbove: boolean
  applied: boolean
  profileHref: string
}) {
  const { match } = props
  return (
    <>
      <h2 className="mb-2 font-semibold">How you fit</h2>
      {match.known ? (
        <MatchDetail match={match} reader="candidate" skillsAbove={props.skillsAbove} />
      ) : (
        <p className="text-sm text-slate-700">
          Your profile has no skills yet. Add three or four, and you see here which of the skills
          this job asks for are in it.
        </p>
      )}
      <p className="mt-3 text-xs text-slate-500">
        From your profile as it is today
        {props.applied ? '; your application keeps the copy you sent' : ''}. Only you see this.{' '}
        <Link href={props.profileHref} className="text-brand-700 underline">
          {match.known ? 'Edit your profile' : 'Add your skills'}
        </Link>
      </p>
    </>
  )
}

export type Ranking = {
  known: number
  unknown: number
  unknownPage: number
  advertHasSkills: boolean
}

/** Above a list sorted by match: what the order means, and who is not in it. */
export function RankingNote(props: { ranking: Ranking; editHref: string; unknownHref: string }) {
  const { ranking } = props
  if (!ranking.advertHasSkills) {
    return (
      <p className="mb-3 text-sm text-slate-600">
        The advert has no tags, so there is nothing to compare applicants with.{' '}
        <Link href={props.editHref} className="text-brand-700 underline">
          Add the skills it asks for
        </Link>
      </p>
    )
  }
  return (
    <p className="mb-3 text-sm text-slate-600">
      Sorted by the skills, years and passed skill tests on the application. Nobody is left out, and
      no stage changes because of it.
      {ranking.unknown > 0 ? (
        <>
          {' '}
          <Link href={props.unknownHref} className="text-brand-700 underline">
            {ranking.unknown} {ranking.unknown === 1 ? 'applicant is' : 'applicants are'} listed
            apart
          </Link>{' '}
          for lack of information.
        </>
      ) : null}
    </p>
  )
}

export const UNKNOWN_MATCHES_ID = 'not-compared'

/** Opens the part of the list without scores. */
export function UnknownHeading() {
  return (
    <h2 id={UNKNOWN_MATCHES_ID} className="bg-slate-50 px-5 py-3 text-sm text-slate-700">
      <span className="font-semibold">Not enough information</span>, newest first. These
      applications name no skills to compare, which says nothing against the people.
    </h2>
  )
}
