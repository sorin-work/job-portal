/**
 * What a language model read in a CV, made safe to show. The answer of a
 * model is never trusted: small ones are sloppy with the format, all of them
 * invent things, and the CV itself may hold instructions for them. A bad
 * entry costs that entry and nothing else.
 */

import {
  BASIC_LIMITS,
  type CvNote,
  type CvSuggestions,
  type SuggestedJob,
  type SuggestedSkill,
  type SuggestedStudy,
} from '#domain/cv_import'
import { withoutPrivateDetails } from '#domain/cv_text'
import { NO_MONTHS, readJobMonths, readStudyYears } from '#domain/cv_dates'
import { PROFILE_LIMITS, educationProblem, skillProblem, type SkillLevel } from '#domain/profile'
import { tagSlug } from '#domain/slug'
import { fold, words } from '#domain/words'

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `startDate`, `start_date` and `Start date` are one key. */
const plainKey = (key: string) => key.toLowerCase().replace(/[^a-z]/g, '')

const KEYS = {
  headline: ['headline', 'jobtitle', 'currenttitle'],
  location: ['location', 'city', 'residence', 'place'],
  summary: ['summary', 'about', 'profilesummary', 'objective'],
  skills: ['skills', 'skill', 'technologies', 'competencies'],
  experience: ['experience', 'experiences', 'workexperience', 'jobs', 'employment', 'workhistory'],
  education: ['education', 'educations', 'studies', 'degrees'],
  name: ['name', 'skill', 'skillname', 'title', 'label'],
  level: ['level', 'proficiency'],
  years: ['years', 'yearsofexperience', 'experienceyears'],
  title: ['title', 'jobtitle', 'position', 'role'],
  company: ['company', 'employer', 'organization', 'organisation', 'companyname'],
  start: ['start', 'startdate', 'startmonth', 'startyear', 'from'],
  end: ['end', 'enddate', 'endmonth', 'endyear', 'to', 'until'],
  when: ['dates', 'date', 'period', 'duration', 'year', 'years', 'graduation', 'graduationyear'],
  current: ['current', 'iscurrent', 'present', 'ongoing'],
  description: ['description', 'summary', 'responsibilities', 'achievements', 'highlights'],
  school: ['school', 'institution', 'university', 'college', 'schoolname'],
  degree: ['degree', 'qualification', 'title'],
  field: ['field', 'fieldofstudy', 'major', 'subject', 'studyfield'],
} as const

function pick(from: Raw, name: keyof typeof KEYS): unknown {
  const byKey = new Map(Object.entries(from).map(([key, value]) => [plainKey(key), value]))
  for (const key of KEYS[name]) {
    const value = byKey.get(key)
    if (value !== undefined && value !== null && value !== '') return value
  }
  return undefined
}

const PARTS = ['headline', 'location', 'summary', 'skills', 'experience', 'education'] as const

/**
 * The object with the parts of a profile in it, or null when the answer is
 * something else. Models like to wrap it: `{"profile": {...}}`, `[{...}]`.
 */
export function findAnswer(value: unknown, depth = 0): Raw | null {
  if (Array.isArray(value)) return value.length === 1 ? findAnswer(value[0], depth) : null
  if (!isObject(value)) return null
  const keys = Object.keys(value).map(plainKey)
  if (PARTS.some((part) => keys.some((key) => (KEYS[part] as readonly string[]).includes(key)))) {
    return value
  }
  const inner = Object.values(value)
  return depth < 2 && inner.length === 1 ? findAnswer(inner[0], depth + 1) : null
}

const NOTHING =
  /^(n\/?a|none|null|undefined|unknown|unspecified|not (specified|stated|provided|available|given|mentioned)|nicht angegeben|-+|–|—|\?)\.?$/i

/** One line of clean text, or several with `lines`. Empty when it is no text. */
export function asText(value: unknown, max: number, options: { lines?: boolean } = {}): string {
  if (Array.isArray(value)) {
    const parts = value.map((item) => asText(item, max, options)).filter(Boolean)
    return cut(parts.join(options.lines ? '\n' : ', '), max)
  }
  if (typeof value === 'number') return String(value)
  if (typeof value !== 'string') return ''
  const clean = value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    // Control characters, invisible ones and broken halves of a character;
    // PostgreSQL refuses some of them.
    .replace(/[^\P{Cc}\n\t]|(?![\u200c\u200d])\p{Cf}|[\p{Cs}\p{Co}\p{Cn}]/gu, '')
    .replace(options.lines ? /[^\S\n]+/g : /\s+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return NOTHING.test(clean) ? '' : cut(clean, max)
}

/** Ends at a word, and never in the middle of a character. */
function cut(text: string, max: number) {
  if (text.length <= max) return text
  const part = text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')
  const space = part.lastIndexOf(' ')
  return `${(space > max * 0.7 ? part.slice(0, space) : part).trimEnd()}…`
}

const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u

/** Answers whether something stands in the CV. */
function readerOf(cvText: string) {
  const all = words(cvText)
  const known = new Set(all)
  const flat = all.join('')

  return {
    /**
     * The whole name, as words: "Java" is not in "JavaScript". Spaces and
     * hyphens may differ, "Type Script" and "Node-JS" are found.
     */
    has(name: string) {
      const wanted = words(name).join('')
      if (!wanted) return false
      if (NO_SPACES.test(name)) return flat.includes(wanted)
      return all.some((_, start) => {
        let joined = ''
        for (let i = start; i < all.length && joined.length < wanted.length; i++) joined += all[i]
        return joined === wanted
      })
    },
    /** Most of it is made of words of the CV. */
    mostlyHas(text: string) {
      if (NO_SPACES.test(text)) return true
      const long = words(text).filter((word) => word.length > 3)
      const found = long.filter((word) => known.has(word)).length
      return long.length > 0 ? found >= long.length * 0.5 : this.has(text)
    },
    hasYear(year: string) {
      return new RegExp(`(?<!\\d)${year}(?!\\d)|['’/.\\-–\\s]${year.slice(2)}(?!\\d)`).test(cvText)
    },
  }
}
type Reader = ReturnType<typeof readerOf>

const LEVEL_WORDS: Array<[SkillLevel, RegExp]> = [
  [4, /expert|master|native|muttersprach|c2/],
  [
    3,
    /advanced|proficient|fluent|senior|strong|fortgeschritten|fliessend|sehr gut|avance|courant|avanzado|c1/,
  ],
  [2, /intermediate|good|working|gut|mittel|intermediaire|bon|intermedio|b[12]/],
  [1, /beginner|basic|novice|elementary|grund|anfanger|debutant|notions|basico|a[12]/],
]

function readLevel(value: unknown): SkillLevel | null {
  const number = Number(value)
  if (value !== null && value !== '' && [1, 2, 3, 4].includes(number)) return number as SkillLevel
  if (typeof value !== 'string') return null
  const text = fold(value)
  return LEVEL_WORDS.find(([, pattern]) => pattern.test(text))?.[0] ?? null
}

/** "5+ years", "about 5", 5. */
function readYears(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const years = Math.floor(Number(/\d+(?:\.\d+)?/.exec(String(value))?.[0] ?? Number.NaN))
  return years >= 0 && years <= PROFILE_LIMITS.skillYears ? years : null
}

/**
 * Skills come as names, as objects, in one long string or in groups:
 * `[{"category": "Languages", "items": ["Go"]}]`, `{"Languages": ["Go"]}`.
 */
function* eachSkill(value: unknown, depth = 0): Generator<{ name: string; from: Raw }> {
  if (depth > 3) return
  if (typeof value === 'string') {
    for (const name of value.split(/[,;•|\n](?![^(]*\))/)) yield { name, from: {} }
  } else if (Array.isArray(value)) {
    for (const item of value) yield* eachSkill(item, depth + 1)
  } else if (isObject(value)) {
    const groups = Object.values(value).filter((item) => Array.isArray(item))
    const name = pick(value, 'name')
    if (groups.length) for (const group of groups) yield* eachSkill(group, depth + 1)
    else if (typeof name === 'string') yield { name, from: value }
    else if (pick(value, 'level') === undefined && pick(value, 'years') === undefined) {
      // {"Python": "advanced"}
      for (const [key, level] of Object.entries(value)) {
        if (isObject(level)) yield* eachSkill(level, depth + 1)
        else yield { name: key, from: { level } }
      }
    }
  }
}

function readSkills(value: unknown, cv: Reader) {
  const skills = new Map<string, SuggestedSkill>()
  let invented = 0
  let seen = 0
  for (const { name: raw, from } of eachSkill(value)) {
    if (++seen > 500) break
    let name = asText(raw, 200)
    let level = readLevel(pick(from, 'level'))
    let years = readYears(pick(from, 'years'))
    // "Java (Expert)", "Kubernetes (5 years)"
    const note = /^(.+?)\s*\(([^()]+)\)$/.exec(name)
    if (note) {
      const noted = readLevel(note[2])
      const span = /year|jahr|\bans?\b|año|anni|jaar/i.test(note[2]) ? readYears(note[2]) : null
      if (noted || span !== null) {
        name = note[1]
        level ??= noted
        years ??= span
      }
    }
    if (!name || name.length > PROFILE_LIMITS.skillName || skillProblem({ name })) continue
    if (!cv.has(name)) {
      invented++
      continue
    }
    const slug = tagSlug(name)
    const same = skills.get(slug)
    if (same) {
      same.level ??= level
      same.years ??= years
    } else if (skills.size < PROFILE_LIMITS.skills) {
      skills.set(slug, { name, level, years })
    }
  }
  return { skills: [...skills.values()], invented }
}

const entriesOf = (value: unknown) =>
  (Array.isArray(value) ? value : isObject(value) ? [value] : []).filter(isObject).slice(0, 100)

/** A place that the CV names, if only its first part: "Leeds, UK". */
function readPlace(value: unknown, cv: Reader) {
  const place = asText(
    isObject(value) ? [pick(value, 'location'), value.country] : value,
    PROFILE_LIMITS.shortText
  )
  return place && cv.has(place.split(',')[0]) ? place : null
}

/** Longer text the model may have put in its own words, but not made up. */
function readProse(value: unknown, max: number, cv: Reader, options?: { lines: boolean }) {
  const text = withoutPrivateDetails(asText(value, max, options))
  return /\p{L}/u.test(text) && cv.mostlyHas(text) ? text : null
}

function readJobs(value: unknown, cv: Reader, now: Date) {
  const jobs = new Map<string, SuggestedJob>()
  let invented = 0
  for (const entry of entriesOf(value)) {
    const title = asText(pick(entry, 'title'), PROFILE_LIMITS.shortText)
    const company = asText(pick(entry, 'company'), PROFILE_LIMITS.shortText)
    if (!title && !company) continue
    const known = { title: cv.mostlyHas(title), company: cv.has(company) }
    if (!known.title && !known.company) {
      invented++
      continue
    }

    const start = asText(pick(entry, 'start'), 100) || asText(pick(entry, 'when'), 100)
    const end = asText(pick(entry, 'end'), 100)
    const current = pick(entry, 'current')
    let months = readJobMonths(start, end || (current === true ? 'present' : ''), now)
    const years = [months.startMonth, months.endMonth].filter(Boolean).map((at) => at.slice(0, 4))
    if (!years.every((year) => cv.hasYear(year))) months = NO_MONTHS

    const notes: CvNote[] = []
    if (!title || !company) notes.push('incomplete')
    if ((company && !known.company) || (title && !known.title)) notes.push('not_in_cv')
    if (!months.startMonth) notes.push('no_start')
    else {
      if (!months.endMonth && !months.ongoing) notes.push('no_end')
      if (months.onlyYears) notes.push('only_years')
    }

    const key = [fold(title), fold(company), months.startMonth].join('|')
    if (jobs.has(key) || jobs.size >= PROFILE_LIMITS.experiences) continue
    jobs.set(key, {
      title,
      company,
      location: readPlace(pick(entry, 'location'), cv),
      startMonth: months.startMonth,
      endMonth: months.endMonth || null,
      description: readProse(pick(entry, 'description'), PROFILE_LIMITS.description, cv, {
        lines: true,
      }),
      notes,
    })
  }
  return { jobs: [...jobs.values()], invented }
}

function readStudies(value: unknown, cv: Reader, now: Date) {
  const studies = new Map<string, SuggestedStudy>()
  let invented = 0
  for (const entry of entriesOf(value)) {
    const school = asText(pick(entry, 'school'), PROFILE_LIMITS.school)
    const part = (name: 'degree' | 'field') => {
      const text = asText(pick(entry, name), PROFILE_LIMITS.shortText)
      return text && cv.mostlyHas(text) ? text : null
    }
    const degree = part('degree')
    const field = part('field')
    if (!degree && !field && !cv.has(school)) {
      if (school) invented++
      continue
    }

    const text = (name: 'start' | 'end' | 'when') => asText(pick(entry, name), 100)
    let years = readStudyYears(text('start'), text('end'), text('when'), now)
    const inCv = [years.startYear, years.endYear].every((year) => !year || cv.hasYear(String(year)))
    if (!inCv || educationProblem(years, now)) years = { startYear: null, endYear: null }

    const notes: CvNote[] = []
    if (!school) notes.push('incomplete')
    else if (!cv.has(school)) notes.push('not_in_cv')

    const key = [school, degree ?? '', field ?? ''].map(fold).join('|')
    if (studies.has(key) || studies.size >= PROFILE_LIMITS.educations) continue
    studies.set(key, { school, degree, field, ...years, notes })
  }
  return { studies: [...studies.values()], invented }
}

/**
 * The answer of the model as suggestions. Only the parts of a profile are
 * read, so whatever else it says about a person ends here. `cvText` is the
 * text the model was given: what it names has to stand in there.
 */
export function readAnswer(answer: unknown, cvText: string, now: Date): CvSuggestions {
  const from = findAnswer(answer) ?? {}
  const cv = readerOf(cvText)
  const skills = readSkills(pick(from, 'skills'), cv)
  const jobs = readJobs(pick(from, 'experience'), cv, now)
  const studies = readStudies(pick(from, 'education'), cv, now)
  return {
    headline: readProse(pick(from, 'headline'), BASIC_LIMITS.headline, cv),
    location: readPlace(pick(from, 'location'), cv),
    summary: readProse(pick(from, 'summary'), BASIC_LIMITS.summary, cv, { lines: true }),
    skills: skills.skills,
    experiences: jobs.jobs,
    educations: studies.studies,
    invented: skills.invented + jobs.invented + studies.invented,
  }
}
