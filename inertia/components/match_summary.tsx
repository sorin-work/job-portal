import { Link } from '@inertiajs/react'
import { formatDuration } from '@domain/profile'
import { SENIORITIES } from '@domain/job_options'
import type { Match, MatchReason } from '@domain/matching'

const GROUPS = { required: 'required skills', nice: 'nice-to-have skills', any: 'skills' } as const

function yearsText(years: number) {
  return years === 0 ? 'less than a year' : `${years} ${years === 1 ? 'year' : 'years'}`
}

function reasonText(reason: MatchReason) {
  switch (reason.type) {
    case 'skills': {
      const count = `${reason.matched} of ${reason.total} ${GROUPS[reason.group]}`
      return reason.missing.length ? `${count}, missing ${reason.missing.join(', ')}` : count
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
export function MatchLine({ match }: { match: Match }) {
  if (!match.known) return null
  return (
    <span className="block text-sm break-words text-slate-600">
      <span className="font-medium text-slate-900">Match {match.score} of 100</span>
      {match.coverage === 'partial' ? ' (rough, some years are missing)' : ''}:{' '}
      {match.reasons.map(reasonText).join(' · ')}
    </span>
  )
}

function MatchDetail({ match }: { match: Extract<Match, { known: true }> }) {
  return (
    <>
      <p className="font-medium">Match {match.score} of 100</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
        {match.reasons.map((reason, index) => (
          <li key={index} className="break-words first-letter:uppercase">
            {reasonText(reason)}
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
        <MatchDetail match={match} />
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
export function YourMatch({ match }: { match: Match }) {
  return (
    <>
      <h2 className="mb-2 font-semibold">How you fit</h2>
      {match.known ? (
        <MatchDetail match={match} />
      ) : (
        <p className="text-sm text-slate-700">
          Not enough information: your profile has no skills yet.
        </p>
      )}
      <p className="mt-3 text-xs text-slate-500">
        From your profile as it is today. Only you see this.{' '}
        <Link href="/profile" className="text-brand-700 underline">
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
