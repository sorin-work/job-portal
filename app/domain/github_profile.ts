/**
 * Suggestions from the public repositories of a GitHub account.
 *
 * The bytes per language are a poor measure: a generated file outweighs a
 * year of careful work, and nobody can tell from them who wrote what, how
 * well, or for how long. So they only decide which languages are named and
 * which box is ticked. No level and no years come from them, and next to each
 * skill stands what it is based on.
 */

import {
  NO_SUGGESTIONS,
  type CvSuggestions,
  type SkillEvidence,
  type SuggestedLink,
  type SuggestedSkill,
} from '#domain/cv_import'
import { PROFILE_LIMITS, monthOf, skillProblem } from '#domain/profile'

/** A repository as GitHub lists it, with what matters here. */
export type ListedRepository = {
  name: string
  fork: boolean
  /** A copy of a repository that lives somewhere else. */
  mirror: boolean
  empty: boolean
  createdAt: Date
  pushedAt: Date
}

export type Repository = ListedRepository & {
  url: string
  /** Bytes of code by language, as GitHub counts them. */
  languages: Record<string, number>
}

/** What was looked at, for the sentences above the suggestions. */
export type GithubReading = {
  read: Repository[]
  forks: number
  empty: number
  /** Not asked for, because there are so many. */
  older: number
  /** Asked for without an answer that could be used. */
  unreadable: number
}

/** Below this share of a repository a language is a detail of it. */
const MIN_SHARE = 0.05
/** Less code than this in every repository says nothing much. */
const MIN_BYTES = 1000
const SHOWN = 5

/** Counted by GitHub as code, and nobody's skill: manual pages and generated scripts. */
const NO_SKILL = new Set(['Roff', 'M4', 'Procfile', 'Rich Text Format'])

/** Which repositories to ask about, the latest work first. */
export function chooseRepositories(listed: ListedRepository[], limit: number) {
  const own = listed.filter((one) => !one.fork && !one.mirror)
  const full = own
    .filter((one) => !one.empty)
    .sort((a, b) => b.pushedAt.getTime() - a.pushedAt.getTime())
  return {
    chosen: full.slice(0, limit),
    forks: listed.length - own.length,
    empty: own.length - full.length,
    older: Math.max(0, full.length - limit),
  }
}

type Found = { repository: Repository; share: number; bytes: number; main: boolean }

export function suggestedSkills(repositories: Repository[]): SuggestedSkill[] {
  const languages = new Map<string, Found[]>()
  for (const repository of repositories) {
    const code = Object.entries(repository.languages).filter(([name]) => !NO_SKILL.has(name))
    const total = code.reduce((sum, [, bytes]) => sum + bytes, 0)
    const most = Math.max(...code.map(([, bytes]) => bytes))
    for (const [name, bytes] of code) {
      const share = bytes / total
      if (!(share >= MIN_SHARE)) continue
      const found = { repository, share, bytes, main: bytes === most }
      languages.set(name, [...(languages.get(name) ?? []), found])
    }
  }

  return [...languages]
    .filter(([name]) => name.length <= PROFILE_LIMITS.skillName && !skillProblem({ name }))
    .map(([name, found]) => {
      const evidence = evidenceOf(found)
      const small = evidence.main === 0 || found.every(({ bytes }) => bytes < MIN_BYTES)
      return {
        name,
        level: null,
        years: null,
        evidence,
        notes: small ? ['small_part' as const] : [],
      }
    })
    .sort(
      (a, b) =>
        b.evidence.main - a.evidence.main ||
        b.evidence.part - a.evidence.part ||
        a.name.localeCompare(b.name, 'en')
    )
    .slice(0, PROFILE_LIMITS.skills)
}

function evidenceOf(found: Found[]): SkillEvidence {
  const main = found.filter((one) => one.main).length
  const times = (pick: (one: Repository) => Date) =>
    found.map(({ repository }) => pick(repository).getTime())
  return {
    main,
    part: found.length - main,
    repositories: [...found]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, SHOWN)
      .map(({ repository: { name, url }, share }) => ({
        name,
        url,
        share: Math.round(share * 100),
      })),
    from: monthOf(new Date(Math.min(...times((one) => one.createdAt)))),
    until: monthOf(new Date(Math.max(...times((one) => one.pushedAt)))),
  }
}

const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`

function remarksOn({ read, forks, empty, older, unreadable }: GithubReading) {
  const remarks = [
    read.length
      ? `${count(read.length, 'public repository', 'public repositories')} of your own ${read.length === 1 ? 'was' : 'were'} read, archived ones included.`
      : 'There is no public repository of your own with code in it, so no skill is suggested.',
  ]
  if (forks) {
    remarks.push(`${count(forks, 'fork or mirror is', 'forks and mirrors are')} not counted.`)
  }
  if (empty) remarks.push(`${count(empty, 'empty one is', 'empty ones are')} left out.`)
  if (older) {
    remarks.push(
      `${count(older, 'more was', 'more were')} not read: only the ${read.length + unreadable} with the latest changes are.`
    )
  }
  if (unreadable) {
    remarks.push(`GitHub gave no answer about ${count(unreadable, 'repository', 'repositories')}.`)
  }
  return remarks
}

/**
 * A web address somebody typed, as a link that is safe to show: http or https,
 * a real host name, no user name in front of it. Null for anything else.
 */
export function cleanLink(text: string | null | undefined): string | null {
  const typed = text?.trim()
  if (!typed || /\s/.test(typed)) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password || !/[^.]\.[^.]/.test(url.hostname)) return null
  return url.href.length <= 255 ? url.href : null
}

export function readGithubAccount(
  account: { id: number; url: string; website: string | null },
  reading: GithubReading,
  now: Date
): CvSuggestions & { remarks: string[] } {
  const links: SuggestedLink[] = [
    { url: account.url, githubId: account.id, confirmedAt: now.toISOString() },
  ]
  const website = cleanLink(account.website)
  if (website && website.replace(/\/$/, '') !== account.url) {
    links.push({ url: website, githubId: null, confirmedAt: null })
  }
  return {
    ...NO_SUGGESTIONS,
    skills: suggestedSkills(reading.read),
    links,
    remarks: remarksOn(reading),
  }
}
