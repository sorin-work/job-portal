/**
 * Suggestions from the files a member of LinkedIn can download there ("Get a
 * copy of your data"). Columns are recognised by the names LinkedIn gives
 * them, and nothing is guessed: a file with other columns gives no
 * suggestions, and the candidate reads why.
 */

import { asText } from '#domain/cv_answer'
import { readJobMonths, readStudyYears } from '#domain/cv_dates'
import {
  BASIC_LIMITS,
  NO_SUGGESTIONS,
  type CvNote,
  type CvSuggestions,
  type SuggestedJob,
  type SuggestedSkill,
  type SuggestedStudy,
} from '#domain/cv_import'
import { CsvUnreadable, parseCsv } from '#domain/csv_reader'
import { PROFILE_LIMITS, educationProblem, skillProblem } from '#domain/profile'
import { tagSlug } from '#domain/slug'
import { fold } from '#domain/words'

/** The only files of the archive that are looked at. */
export const LINKEDIN_FILES = [
  'Profile.csv',
  'Positions.csv',
  'Education.csv',
  'Skills.csv',
] as const
export type LinkedInFile = (typeof LINKEDIN_FILES)[number]

/** LinkedIn has room for a hundred skills, a profile here for fifty. */
const SKILLS_SHOWN = 100
/** Some files of an export start with a few lines of notes. */
const LINES_BEFORE_HEADER = 20

/** Undefined without such a file, null when it is not UTF-8. */
type FileText = string | null | undefined

type Row<Column extends string> = Record<Column, string>
type Table<Column extends string> = {
  rows: Array<Row<Column>>
  has: (column: Column) => boolean
}

const plain = (cell: string) => cell.trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * The rows below the first line that has all the needed columns. Other columns
 * are optional or not read at all.
 */
function readTable<Column extends string>(
  file: LinkedInFile,
  text: FileText,
  needed: Column[],
  optional: Column[],
  remarks: string[]
): Table<Column> {
  const nothing: Table<Column> = { rows: [], has: () => false }
  if (text === undefined) {
    remarks.push(`There is no ${file} in the file from LinkedIn.`)
    return nothing
  }
  if (text === null) {
    remarks.push(
      `${file} is not saved as UTF-8, as LinkedIn does it, so nothing was taken from it. ` +
        'Was it changed in another program?'
    )
    return nothing
  }
  let lines: string[][]
  try {
    lines = parseCsv(text)
  } catch (error) {
    if (!(error instanceof CsvUnreadable)) throw error
    remarks.push(`${file} is damaged or far too long, so nothing was taken from it.`)
    return nothing
  }

  const header = lines
    .slice(0, LINES_BEFORE_HEADER)
    .findIndex((line) =>
      needed.every((column) => line.some((cell) => plain(cell) === plain(column)))
    )
  if (header === -1) {
    const found = asText((lines[0] ?? []).slice(0, 12).join(', '), 160)
    const wanted = needed.map((column) => `"${column}"`).join(', ')
    remarks.push(
      `${file} has other columns than we know, so nothing was taken from it. ` +
        `We look for ${wanted}; it starts with: ${found || 'nothing'}.`
    )
    return nothing
  }

  const names = lines[header].map(plain)
  const places = [...needed, ...optional].map(
    (column) => [column, names.indexOf(plain(column))] as const
  )
  const body = lines.slice(header + 1)
  // A quote or comma gone wrong moves everything after it into other columns.
  const rows = body.filter((line) => line.length <= names.length)
  if (rows.length < body.length) {
    const count = body.length - rows.length
    remarks.push(
      `${count} ${count === 1 ? 'line' : 'lines'} of ${file} could not be read and ${count === 1 ? 'is' : 'are'} left out.`
    )
  }
  return {
    rows: rows.map(
      (line) =>
        Object.fromEntries(places.map(([column, at]) => [column, line[at] ?? ''])) as Row<Column>
    ),
    has: (column) => places.some(([name, at]) => name === column && at !== -1),
  }
}

/**
 * LinkedIn writes "Mar 2021" or "2014". Whatever could be read in two ways,
 * such as 3/4/2021, is left for the candidate to fill in.
 */
const CLEAR_DATE =
  /^(?:\p{L}[\p{L}\p{M}]*\.?\s+(?:de\s+)?\d{4}|\d{4}|\d{4}-\d{2}|\d{1,2}[./]\d{4})$/u
const clearDate = (value: string) => {
  const date = asText(value, 60)
  return CLEAR_DATE.test(date) ? date : ''
}

function readBasics(text: FileText, remarks: string[]) {
  const table = readTable('Profile.csv', text, ['Headline'], ['Summary', 'Geo Location'], remarks)
  const row = table.rows[0]
  if (!row) return {}
  return {
    headline: asText(row['Headline'], BASIC_LIMITS.headline) || null,
    location: asText(row['Geo Location'], BASIC_LIMITS.location) || null,
    summary: asText(row['Summary'], BASIC_LIMITS.summary, { lines: true }) || null,
  }
}

function readPositions(text: FileText, now: Date, remarks: string[]) {
  const table = readTable(
    'Positions.csv',
    text,
    ['Company Name', 'Title', 'Started On'],
    ['Finished On', 'Location', 'Description'],
    remarks
  )
  const jobs = new Map<string, SuggestedJob>()
  for (const row of table.rows) {
    const title = asText(row['Title'], PROFILE_LIMITS.shortText)
    const company = asText(row['Company Name'], PROFILE_LIMITS.shortText)
    if (!title && !company) continue

    const finished = row['Finished On'].trim()
    const months = readJobMonths(clearDate(row['Started On']), clearDate(finished), now)
    // An empty end is how LinkedIn says "still there", if it has the column.
    const ongoing = months.ongoing || (table.has('Finished On') && !finished)

    const notes: CvNote[] = []
    if (!title || !company) notes.push('incomplete')
    if (!months.startMonth) notes.push('no_start')
    else {
      if (!months.endMonth && !ongoing) notes.push('no_end')
      if (months.onlyYears) notes.push('only_years')
    }
    const key = [fold(title), fold(company), months.startMonth].join('|')
    if (jobs.has(key)) continue
    jobs.set(key, {
      title,
      company,
      location: asText(row['Location'], PROFILE_LIMITS.shortText) || null,
      startMonth: months.startMonth,
      endMonth: months.endMonth || null,
      description: asText(row['Description'], PROFILE_LIMITS.description, { lines: true }) || null,
      notes,
    })
  }
  return firstOf([...jobs.values()], PROFILE_LIMITS.experiences, 'jobs', remarks)
}

function readEducation(text: FileText, now: Date, remarks: string[]) {
  const table = readTable(
    'Education.csv',
    text,
    ['School Name'],
    ['Degree Name', 'Start Date', 'End Date'],
    remarks
  )
  const studies = new Map<string, SuggestedStudy>()
  for (const row of table.rows) {
    const school = asText(row['School Name'], PROFILE_LIMITS.school)
    const degree = asText(row['Degree Name'], PROFILE_LIMITS.shortText) || null
    if (!school && !degree) continue
    let years = readStudyYears(clearDate(row['Start Date']), clearDate(row['End Date']), '', now)
    if (educationProblem(years, now)) years = { startYear: null, endYear: null }
    const key = [fold(school), fold(degree ?? ''), years.startYear].join('|')
    if (studies.has(key)) continue
    // The export has no column of its own for the field of study.
    studies.set(key, {
      school,
      degree,
      field: null,
      ...years,
      notes: school ? [] : ['incomplete'],
    })
  }
  return firstOf([...studies.values()], PROFILE_LIMITS.educations, 'courses', remarks)
}

function readSkills(text: FileText, remarks: string[]) {
  const table = readTable('Skills.csv', text, ['Name'], [], remarks)
  const skills = new Map<string, SuggestedSkill>()
  let unfit = 0
  for (const row of table.rows) {
    const name = asText(row['Name'], 200)
    if (!name) continue
    if (name.length > PROFILE_LIMITS.skillName || skillProblem({ name })) unfit++
    else if (!skills.has(tagSlug(name)))
      skills.set(tagSlug(name), { name, level: null, years: null })
  }
  if (unfit) {
    remarks.push(
      `${unfit} ${unfit === 1 ? 'skill is' : 'skills are'} left out: longer than ` +
        `${PROFILE_LIMITS.skillName} characters, or without a Latin letter or digit.`
    )
  }
  return firstOf([...skills.values()], SKILLS_SHOWN, 'skills', remarks)
}

function firstOf<T>(items: T[], limit: number, what: string, remarks: string[]) {
  if (items.length > limit) {
    remarks.push(`Only the first ${limit} of ${items.length} ${what} are shown.`)
  }
  return items.slice(0, limit)
}

/** `files` has the text of each file that was in the archive. */
export function readLinkedInExport(
  files: Partial<Record<LinkedInFile, string | null>>,
  now: Date
): CvSuggestions & { remarks: string[] } {
  const remarks: string[] = []
  return {
    ...NO_SUGGESTIONS,
    ...readBasics(files['Profile.csv'], remarks),
    experiences: readPositions(files['Positions.csv'], now, remarks),
    educations: readEducation(files['Education.csv'], now, remarks),
    skills: readSkills(files['Skills.csv'], remarks),
    remarks,
  }
}
