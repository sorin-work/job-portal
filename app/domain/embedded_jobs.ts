/**
 * The open adverts of a company on its own site: a list in a frame, a script
 * tag that puts the frame there, and the same list as JSON. All of it is on
 * the public pages already. See docs/embedded-jobs.md.
 */

/**
 * For how long a browser or a proxy may keep a list. A hidden advert is gone
 * from every list that is loaded after this time.
 */
export const LIST_SECONDS = 60
/** The script has no adverts in it and changes with a new version of the app. */
export const SCRIPT_SECONDS = 60 * 60

/** The newest ones; below them is a link to the rest. */
export const MAX_LISTED = 100

export const THEMES = { light: 'Light', dark: 'Dark' } as const
export type Theme = keyof typeof THEMES

export function parseTheme(value: unknown): Theme {
  return value === 'dark' ? 'dark' : 'light'
}

/**
 * How a company is named in a snippet: "12-acme". Only the number counts, as
 * with adverts, because nobody goes back to their site when a slug changes.
 */
export function companyRef(company: { id: number; slug: string }) {
  return `${company.id}-${company.slug}`
}

const framePath = (ref: string, theme: Theme) =>
  `/embed/${ref}${theme === 'dark' ? '?theme=dark' : ''}`

/** What a company copies. Nothing in it needs escaping: a reference is [0-9a-z-]. */
export function snippets(origin: string, ref: string, theme: Theme) {
  const dark = theme === 'dark' ? ' data-theme="dark"' : ''
  return {
    // The link is there for whoever has no script; the script takes it away.
    script: [
      '<div>',
      `  <a href="${origin}/embed/${ref}">See our open jobs</a>`,
      `  <script async src="${origin}/embed/jobs.js" data-company="${ref}"${dark}></script>`,
      '</div>',
    ].join('\n'),
    // Attributes and no style, which a strict security policy would drop.
    frame: `<iframe src="${origin}${framePath(ref, theme)}" title="Open jobs" width="100%" height="600" frameborder="0"></iframe>`,
    json: `${origin}/embed/${ref}/jobs.json`,
    preview: framePath(ref, theme),
  }
}

/** A height the framed page says it needs, or null for any other message. */
export function heightIn(message: unknown): number | null {
  const height = (message as { jobPortalHeight?: unknown } | null)?.jobPortalHeight
  return typeof height === 'number' && height > 0 ? Math.min(Math.ceil(height), 20_000) : null
}

/* ------------------------------------------------- where somebody came from */

/** How somebody got here, as far as they let us say. Null: nothing is known. */
export const APPLICATION_SOURCES = { company_site: 'Your own site' } as const
export type ApplicationSource = keyof typeof APPLICATION_SOURCES

const MARK = 'via=site'

/** The address of an advert for a list on the company's site. */
export function fromSitePath(path: string) {
  return `${path}?${MARK}`
}

export function isFromSite(url: string) {
  return (url.split('?')[1] ?? '').split('&').includes(MARK)
}

/** Where "Apply now" leads from the page at `url`. */
export function applyPath(path: string, url: string) {
  return isFromSite(url) ? `${path}/apply/from-site` : `${path}/apply`
}

/** Adverts somebody pressed "Apply now" on after coming from a company's site. */
export const NOTES_KEPT = 10

export function readNotes(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((id) => Number.isInteger(id)) : []
}

export function addNote(notes: number[], jobId: number) {
  return [...dropNote(notes, jobId), jobId].slice(-NOTES_KEPT)
}

export function dropNote(notes: number[], jobId: number) {
  return notes.filter((id) => id !== jobId)
}
