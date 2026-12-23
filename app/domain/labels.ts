/**
 * Labels a company puts on its applicants. A list across adverts, such as
 * "to call in spring", is a label seen across adverts and nothing of its own.
 */

export const LABEL_LIMITS = {
  /** Of a company. Nobody finds the right one among a hundred. */
  perCompany: 30,
  /** Characters of a name. More than that is a note. */
  name: 40,
  /** How many people get one in one step: a page of the list. */
  people: 50,
} as const

/** For whoever writes one, wherever that is. */
export const LABEL_HINT =
  'A label says something about a person. Candidates can ask what is stored about them, and then they read it.'

/** The name as it is stored: one line, without spaces or signs nobody sees. */
export function cleanLabel(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
}

/** Two names with the same key are one label: "Java", "java" and "Java ". */
export function labelKey(name: string): string {
  return cleanLabel(name).toLowerCase()
}

/** What is wrong with a name, or null. */
export function labelProblem(name: string): string | null {
  const clean = cleanLabel(name)
  if (!/[\p{L}\p{N}\p{S}]/u.test(clean)) return 'Write a name for the label.'
  if ([...clean].length > LABEL_LIMITS.name) {
    return `Keep the name to ${LABEL_LIMITS.name} characters. For more there are the team notes.`
  }
  return null
}

/** What somebody can filter the people of a label by. */
export const CONTACT_STAGE = 'contact'

export const CONTACT_STAGE_LABEL = 'Contact from the pool'
