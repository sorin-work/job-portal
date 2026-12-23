import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import type Application from '#models/application'
import Company from '#models/company'
import Job from '#models/job'
import {
  MAX_LISTED,
  addNote,
  dropNote,
  readNotes,
  type ApplicationSource,
} from '#domain/embedded_jobs'
import { periodStart } from '#domain/hiring_report'
import { parseJobRef } from '#domain/job_ref'

/* ---------------------------------------------------------------- the list */

/**
 * The open adverts of a company, the newest first, or null when there is no
 * such company. A suspended one has none, which looks like any other company
 * without open adverts.
 */
export async function openJobsOf(ref: unknown) {
  const parsed = parseJobRef(String(ref))
  const company = parsed && (await Company.find(parsed.id))
  if (!company) return null
  const page = await Job.query()
    .withScopes((scopes) => scopes.listed())
    .where('jobs.company_id', company.id)
    .preload('company')
    .preload('tags')
    .orderBy('jobs.published_at', 'desc')
    .orderBy('jobs.id', 'desc')
    .paginate(1, MAX_LISTED)
  return { company, jobs: page.all(), total: page.total }
}

/** Files that other sites get as they are, or that stand in the framed page. */
const files = new Map<string, Promise<{ text: string; hash: string }>>()

export function embedFile(name: 'jobs.js' | 'height.js' | 'list.css') {
  const known = files.get(name)
  if (known) return known
  const file = readFile(app.makePath('resources/embed', name), 'utf8').then((text) => ({
    text,
    // For the security policy: what stands in the page may run, nothing else.
    hash: `'sha256-${createHash('sha256').update(text).digest('base64')}'`,
  }))
  files.set(name, file)
  return file
}

/* ------------------------------------------------- where somebody came from */

/**
 * Pressing "Apply now" on an advert that was opened from the company's site
 * leaves the number of the advert in the session, so that it outlives signing
 * in and creating an account. There is a session with or without it, and
 * looking at adverts leaves nothing.
 */
const NOTES = 'from_site'

export function noteFromSite({ session }: HttpContext, jobId: number) {
  session.put(NOTES, addNote(readNotes(session.get(NOTES)), jobId))
}

export function cameFromSite({ session }: HttpContext, jobId: number) {
  return readNotes(session.get(NOTES)).includes(jobId)
}

export function forgetFromSite({ session }: HttpContext, jobId: number) {
  const before = readNotes(session.get(NOTES))
  const after = dropNote(before, jobId)
  if (after.length < before.length) session.put(NOTES, after)
}

/**
 * Part of the transaction that makes the application. Only when the form said
 * so: whoever unticked it or was not asked is not reported.
 */
export async function storeSource(ctx: HttpContext, application: Application) {
  if (!['1', 'true', true].includes(ctx.request.input('fromSite'))) return
  if (!cameFromSite(ctx, application.jobId)) return
  await application.merge({ source: 'company_site' }).save()
}

/** Who applied in the last six months, as on the page about hiring, and how many through the site. */
export async function appliedFromSite(companyId: number, now = new Date()) {
  const source: ApplicationSource = 'company_site'
  const row = await db
    .from('applications')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .where('jobs.company_id', companyId)
    .where('applications.created_at', '>=', periodStart('6', now)!)
    .select(
      db.raw('count(*)::int as total'),
      db.raw('count(*) filter (where applications.source = ?)::int as from_site', [source])
    )
    .first()
  return { total: row.total as number, fromSite: row.from_site as number }
}
