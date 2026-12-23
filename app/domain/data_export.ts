/**
 * "Download my data": what the archive looks like, its limits and its words.
 * Which table goes where is in app/services/data_export/tables.ts.
 */

/**
 * What companies wrote about somebody (notes, ratings, forms about talks,
 * corrected scores) and what a model suggested about them is about that person,
 * so it is in their archive, without the names of those who wrote it.
 *
 * THIS IS THE ONE PLACE TO DECIDE OTHERWISE. With `false` the file is left out,
 * and the archive, the privacy page and the hints for the teams say that the
 * company can be asked instead.
 */
export const INCLUDES_WHAT_WAS_WRITTEN: boolean = true

/** How long an archive waits for its owner. */
export const EXPORT_KEEP_DAYS = 3
/** One an hour. */
export const EXPORT_EVERY_MINUTES = 60

const MB = 1024 * 1024
/** CVs, recordings and videos in one archive. What is above it becomes a link. */
export const EXPORT_FILES_MAX = 300 * MB
/** What has to stay free on the disk, whatever somebody wants to download. */
export const EXPORT_KEEP_FREE = 1024 * MB

/* ------------------------------------------------------------- the files */

/** The JSON files of the archive, in the order of its first page. */
export const EXPORT_FILES = {
  account: {
    title: 'Your account',
    about:
      'Your name and address here, settings, identity checks, news at your bell, and when you asked for your data.',
  },
  profile: {
    title: 'Your profile',
    about:
      'What you wrote on your profile, your work preferences, what companies can find you by, and suggestions from a CV or another site that still wait for you.',
  },
  applications: {
    title: 'Your applications',
    about:
      'What you sent to each company, the steps with their dates, talks, offers, coding exercises and answers on video or in writing.',
  },
  interviews: {
    title: 'Your interviews',
    about:
      'Written and spoken interviews with every question and answer, how each answer was written, and requests that a person looks again.',
  },
  written: {
    title: 'What was written about you',
    about:
      'Notes, ratings and forms about talks by the teams of companies, and what an AI model suggested about your interviews with the corrections. Without the names of those who wrote it.',
  },
  requests: {
    title: 'Requests from companies',
    about: 'Companies that wrote to you, what you answered and which details you shared.',
  },
  skill_tests: {
    title: 'Your skill tests',
    about: 'When you took which test and how it went.',
  },
  projects: {
    title: 'Your places in projects',
    about: 'What you were offered, what you answered and what happened then.',
  },
  work: {
    title: 'Your work and invoices',
    about: 'Engagements by the hour, your weeks, invoices and payments to you.',
  },
  referrals: {
    title: 'Your referral links',
    about:
      'Links you made to adverts and what came of them. Not who used them, because that is about them.',
  },
  saved_jobs: { title: 'Saved adverts', about: 'The adverts you saved.' },
  alerts: { title: 'Job alerts', about: 'The searches you get emails about.' },
} as const satisfies Record<string, { title: string; about: string }>

export type ExportFile = keyof typeof EXPORT_FILES
export const EXPORT_FILE_KEYS = (Object.keys(EXPORT_FILES) as ExportFile[]).filter(
  (file) => file !== 'written' || INCLUDES_WHAT_WAS_WRITTEN
)

const NAMES: Partial<Record<ExportFile, string>> = { written: 'what_was_written_about_you' }
export const jsonName = (file: ExportFile) => `${NAMES[file] ?? file}.json`

/**
 * The name of a file in the archive. Made of our own words and numbers only,
 * never of a name somebody typed: those can be paths, too long, or forbidden
 * on another system. The original name is in the JSON.
 */
export function pathInArchive(folder: string, name: string, id: number | null, key: string) {
  const ending = /\.([a-z0-9]{1,5})$/.exec(key)?.[1] ?? 'bin'
  return `files/${folder}/${name}${id === null ? '' : `-${id}`}.${ending}`
}

export function archiveName(now: Date) {
  return `my-data-${now.toISOString().slice(0, 10)}.zip`
}

/**
 * Which files go into the archive. The small ones first, so that one large
 * video does not keep out the CVs. The others get a link.
 */
export function chooseFiles<F extends { size: number }>(files: F[], most: number) {
  const inside = new Set<F>()
  let total = 0
  for (const file of [...files].sort((a, b) => a.size - b.size)) {
    if (total + file.size > most) break
    inside.add(file)
    total += file.size
  }
  return inside
}

/* --------------------------------------------------------------- asking */

export type ExportState = 'none' | 'waiting' | 'ready' | 'failed'

/** From when on somebody can ask again. A try that failed does not count. */
export function nextExportAt(last: { state: ExportState; askedAt: Date }): Date | null {
  if (last.state === 'failed' || last.state === 'none') return null
  return new Date(last.askedAt.getTime() + EXPORT_EVERY_MINUTES * 60_000)
}

/** "24 KB", for people. */
export function sizeText(bytes: number) {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`
}

/* ------------------------------------------------------- the page to read */

const SCORES_LATER =
  'Scores of an interview while the company is still deciding about your application. They are in here once it has decided or has let you read them earlier; for a general interview, once no open application shows it. If there is nothing about an interview, this can be the reason, or there are no scores.'

/** What is not in it, and why. For everybody the same, whether they have such a thing or not. */
export const NOT_IN_ARCHIVE = [
  ...(INCLUDES_WHAT_WAS_WRITTEN ? [SCORES_LATER] : []),
  'What a company was looking for with a topic, hidden tests of a coding exercise and what came of them, and the questions of skill tests. They belong to others, who need them for the next person.',
  'Drafts that a company has not sent, such as an offer or a form that is not finished.',
  'Names of people who wrote about you, and anything about other people: whoever used your referral link, who else applied or waits for a place, who else picked a time for a talk.',
  'When a company moved your application to "reviewing", a step it uses for itself, and your position on a waiting list.',
  'Your password, of which we have only a hash that cannot be turned back, and the keys of links and sessions.',
  'What is deleted: recordings and videos whose time was up, news older than 90 days, and the emails we sent, of which we keep no copy.',
  'What is not here: photos and documents of an identity check are with the provider that made it, your bank details with the payment provider, and what a company copied into a system of its own is with that company.',
]

/** About the file with what companies wrote, or instead of it. */
export const ABOUT_WHAT_WAS_WRITTEN = INCLUDES_WHAT_WAS_WRITTEN
  ? 'What companies wrote about you is their record and not ours. It is as they wrote it, and nobody has checked it. If something in it is wrong, if you want it changed, or if you want to know what else a company has about you, ask that company.'
  : 'Companies can write notes, ratings and forms about you here, and correct scores of your interviews. That is their record and not in this archive. Ask the company if you want to know what it wrote.'

/** For the teams, next to a box in which they write about an applicant. */
export const TEAM_HINT = INCLUDES_WHAT_WAS_WRITTEN
  ? 'The applicant does not see it here, but it is in the file when they download their data, without your name.'
  : 'The applicant does not see it here, but can ask your company for it.'

export type ReadmeFacts = {
  madeAt: Date
  person: { name: string; email: string }
  /** The lists of each file with how much is in them. */
  counts: Array<{ file: ExportFile; lists: Array<{ name: string; rows: number }> }>
  files: { inside: number; links: Array<{ url: string; size: number }>; unreadable: string[] }
  site: string
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[sign]!
  )

const words = (name: string) => name.replaceAll('_', ' ')

/** The page that says what is in the archive. It needs nothing from the internet. */
export function readmePage({ madeAt, person, counts, files, site }: ReadmeFacts) {
  const rows = counts.map(({ file, lists }) => {
    const { title, about } = EXPORT_FILES[file]
    const what = lists.map(({ name, rows: n }) => `${words(name)}: ${n}`).join(', ')
    const name = jsonName(file)
    return `<tr><td><a href="${name}">${name}</a></td><td><b>${escapeHtml(title)}</b><br>${escapeHtml(about)}<br><small>${escapeHtml(what)}</small></td></tr>`
  })
  const list = (items: string[]) => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`
  const time = `${madeAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`
  const links = files.links.map(({ url, size }) => {
    const address = escapeHtml(url)
    return `<a href="${address}">${address}</a> (${sizeText(size)})`
  })
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Your data on job-portal</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:48rem;margin:2rem auto;padding:0 1rem;color:#1e293b}
td{vertical-align:top;padding:.5rem 1rem .5rem 0;border-top:1px solid #cbd5e1}
small{color:#475569}
li{margin:.4rem 0;overflow-wrap:anywhere}
</style>
</head>
<body>
<h1>Your data on job-portal</h1>
<p>This is what ${escapeHtml(site)} had stored about ${escapeHtml(person.name)}
(${escapeHtml(person.email)}) on ${time}.
Keep it like your papers: whoever has this archive can read all of it.</p>
<h2>What is in it</h2>
<table>${rows.join('\n')}</table>
<p>The files that end in .json open in any text editor and most browsers, and other programs can read
them. Times are in UTC, the time without a zone of a country. "null" means that nothing is stored
there.${files.inside ? ` In the folder "files" ${files.inside === 1 ? 'is one file' : `are ${files.inside} files`}: your CVs and the recordings and videos that are still stored.` : ''}</p>
${
  links.length
    ? `<p>These were too large for the archive. The links work while you are signed in, as long as the
file is stored:</p>${list(links)}`
    : ''
}
${
  files.unreadable.length
    ? `<p>These could not be read while the archive was made, most likely because they were deleted at that
moment:</p>${list(files.unreadable.map(escapeHtml))}`
    : ''
}
<h2>What companies wrote</h2>
<p>${escapeHtml(ABOUT_WHAT_WAS_WRITTEN)}</p>
<h2>What is not in it, and why</h2>
${list(NOT_IN_ARCHIVE.map(escapeHtml))}
<p>What we store and who sees it is on the page about privacy:
<a href="${escapeHtml(site)}/privacy">${escapeHtml(site)}/privacy</a></p>
</body>
</html>
`
}
