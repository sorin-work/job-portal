import { withoutPrivateDetails } from './cv_text.js'
import { markdownToText } from './markdown.js'
import { maskPersonal, withoutMarks } from './mask.js'
import { publicCandidate, type TalentSource } from './talent.js'

/**
 * What an embedding model gets to read. The texts go to whoever runs the
 * model, so this is an allow-list, and a test fails when something is added.
 */

/**
 * Raise it when the texts are put together differently. Vectors of another
 * version are then not mixed with new ones: an admin computes all of them again.
 */
export const TEXT_VERSION = 1

/** Characters. What comes later in a text adds little, and models have limits. */
export const MEANING_TEXT_MAX = 6000

const cut = (text: string) => text.slice(0, MEANING_TEXT_MAX).trim()

/**
 * What somebody does, from their headline, skills and jobs. It is made from what
 * a company may read in the talent pool, always without the names of employers.
 *
 * Left out besides everything publicCandidate leaves out: the text about
 * themselves, which is about the person more than about the work, and all
 * numbers of years, because they say how old somebody is.
 */
export function profileText(source: TalentSource): string {
  const { headline, skills, experiences } = publicCandidate(
    { ...source, showEmployers: false },
    // Only for the years, which are not used.
    new Date()
  )
  const jobs = experiences.map(({ title, description }) =>
    [title, description].filter(Boolean).join('. ')
  )
  // By name: how well and for how long is not said, so a change of that is none.
  const names = skills.map(({ name }) => name).sort()
  const parts = [headline, names.join(', '), ...jobs]
  const text = parts
    .map((part) => withoutMarks(withoutPrivateDetails(part ?? '')).trim())
    .filter((part) => /\p{L}/u.test(part))
    .join('\n')
  return cut(text)
}

/**
 * What an advert asks for. Everybody can read it, so only contact details of
 * the people behind it are taken out. Company, place and pay are not work.
 */
export function advertText(job: { title: string; description: string; skills: string[] }): string {
  const text = [
    job.title,
    job.skills.join(', '),
    markdownToText(job.description, MEANING_TEXT_MAX),
  ].join('\n')
  return cut(withoutMarks(maskPersonal(text, { fullName: '', phone: null })))
}

/** The words of a search; empty when nothing but contact details is in them. */
export function searchText(query: string): string {
  const text = withoutMarks(maskPersonal(query, { fullName: '', phone: null }))
  return /\p{L}{2}/u.test(text) ? text.replace(/\s+/g, ' ').trim() : ''
}
