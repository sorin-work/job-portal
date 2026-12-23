/**
 * The house company: the one that belongs to whoever runs the board. Its
 * adverts are the board's own, and its admins work on them.
 */

/** Stands next to the company's name wherever visitors read it. */
export const HOUSE_MARK = 'Runs this site'

export const CLIENT_MAX = 120

/** The mail a company's people get, by what it is about. */
export const TEAM_MAIL = {
  applications:
    'New applications, withdrawn ones, answers to offers, places in projects that fill up or open, documents to check before a project starts, and referral rewards to confirm',
  interviews:
    'Interviews, coding exercises and video questions: finished, or somebody would rather not. Requests to look at an interview again',
  contacts: 'Somebody from the talent pool said yes to a request',
  work: 'Weeks of contractors that wait for approval',
  adverts: 'Adverts that end soon, and adverts a moderator hid or showed again',
} as const

export type TeamMail = keyof typeof TEAM_MAIL

export const TEAM_MAIL_KEYS = Object.keys(TEAM_MAIL) as TeamMail[]

/**
 * What an advert says about the client, without the "for" in front of it
 * that people type because the page shows it. Null when nothing is left.
 */
export function cleanClient(text: string | null | undefined): string | null {
  const client = (text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^for\s+/i, '')
  return client && !/^for$/i.test(client) ? client : null
}

/** "for a logistics company in Rotterdam" */
export function clientLine(client: string | null): string | null {
  return client ? `for ${client}` : null
}

/** The company with the client behind it, for lists and emails. */
export function companyWithClient(company: string, client: string | null) {
  return client ? `${company}, ${clientLine(client)}` : company
}
