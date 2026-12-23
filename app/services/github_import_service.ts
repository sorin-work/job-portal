import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import encryption from '@adonisjs/core/services/encryption'
import logger from '@adonisjs/core/services/logger'
import type { CvSuggestions } from '#domain/cv_import'
import { chooseRepositories, readGithubAccount, type Repository } from '#domain/github_profile'
import CvImport from '#models/cv_import'
import { defineJob } from '#services/background/queue'
import { beginImport, changeImport, jobKey } from '#services/cv_import_service'
import { GithubError, type GithubClient } from '#services/github/client'
import { githubClient } from '#services/github/registry'
import { absoluteUrl } from '#services/links'

/**
 * Suggestions from a GitHub account, read once.
 *
 * Going there and coming back are tied together by a random `state` and a PKCE
 * verifier in the session of the person who pressed the button. What GitHub
 * sends back with it is a code; a worker trades it for a token, reads, and
 * ends the access before the suggestions appear. The token is only ever in the
 * memory of that worker, so there is none to steal, to refresh or to delete,
 * and reading again means connecting again.
 */

export const GITHUB_PAGE = '/profile/github'
const CALLBACK = `${GITHUB_PAGE}/callback`
/** As long as GitHub keeps a code. */
const MINUTES = 10
/** Each costs a request. */
const MAX_REPOSITORIES = 100
const AT_ONCE = 4
/** For all of the reading. */
const READING_MS = 60_000

const UNEXPECTED = 'Something went wrong while reading from GitHub. Please connect again.'
const NOT_WITHDRAWN =
  'We could not tell GitHub that we are done. We have kept no access, but this site may still be listed there under Settings, Applications, where you can remove it.'

/** What waits in the session while the person is at GitHub. */
export type PendingConnection = {
  userId: number
  state: string
  verifier: string
  startedAt: number
}

const secret = () => randomBytes(32).toString('base64url')

export function startConnection(client: GithubClient, userId: number) {
  const pending: PendingConnection = {
    userId,
    state: secret(),
    verifier: secret(),
    startedAt: Date.now(),
  }
  const url = client.authorizeUrl({
    state: pending.state,
    challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
    redirectUri: absoluteUrl(CALLBACK),
  })
  return { url, pending }
}

/**
 * Whether an answer from GitHub belongs to a connection that this person
 * started in this browser. Without it, a link could put somebody else's GitHub
 * account on a profile.
 */
export function belongsTogether(
  pending: PendingConnection | undefined,
  userId: number,
  state: unknown
): pending is PendingConnection {
  if (!pending || typeof state !== 'string' || pending.userId !== userId) return false
  const age = Date.now() - pending.startedAt
  // The clock may have been set back a little in the meantime.
  if (Math.abs(age) > MINUTES * 60_000) return false
  const [a, b] = [Buffer.from(pending.state), Buffer.from(state)]
  return a.length === b.length && timingSafeEqual(a, b)
}

const PURPOSE = 'github_code'

/** Has the account read by a worker. A second click while it reads does nothing. */
export async function readAccount(userId: number, input: { code: string; verifier: string }) {
  await beginImport(userId, 'github', (importId, trx) =>
    githubImportJob.add(
      // Worth nothing without the app's secret, nothing after its first use
      // and nothing after ten minutes.
      { importId, grant: encryption.encrypt(input, `${MINUTES} minutes`, PURPOSE) },
      { client: trx, userId, key: jobKey('github', importId) }
    )
  )
}

/**
 * One more try is for a worker that died. If it had used the code already, the
 * candidate is asked to connect again.
 */
export const githubImportJob = defineJob<{ importId: number; grant: string }>('github_import', {
  retryAfter: [1],
  run: ({ importId, grant }) => readFor(importId, grant),
})

async function readFor(importId: number, grant: string) {
  const row = await CvImport.find(importId)
  // Gone with the account, or thrown away. The code is left to run out.
  if (!row?.isRunning) return
  try {
    const suggestions = await readOnce(grant)
    await changeImport(importId, { status: 'ready', suggestions: JSON.stringify(suggestions) })
  } catch (error) {
    const known = error instanceof GithubError
    if (!known) logger.error({ err: error }, 'github import failed')
    else if (error.reason === 'setup') {
      logger.error({ detail: error.detail }, 'github refuses this app, check its settings')
    } else logger.warn({ reason: error.reason, detail: error.detail }, 'github import ended early')
    await changeImport(importId, { status: 'failed', error: known ? error.message : UNEXPECTED })
  }
}

async function readOnce(grant: string): Promise<CvSuggestions> {
  const client = githubClient()
  if (!client) throw new GithubError('setup', 'switched off')
  const input = encryption.decrypt<{ code: string; verifier: string }>(grant, PURPOSE)
  if (!input) throw new GithubError('expired', 'too old')

  const token = await client.exchange({ ...input, redirectUri: absoluteUrl(CALLBACK) })
  let suggestions: Awaited<ReturnType<typeof readWith>>
  try {
    suggestions = await readWith(client, token)
  } catch (error) {
    await withdraw(client, token)
    throw error
  }
  if (!(await withdraw(client, token))) suggestions.remarks.push(NOT_WITHDRAWN)
  return suggestions
}

/** The token is dropped in any case; this tells GitHub to forget it as well. */
async function withdraw(client: GithubClient, token: string) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await client.withdraw(token)
      return true
    } catch (error) {
      const detail = error instanceof GithubError ? error.detail : 'unexpected'
      logger.warn({ attempt, detail }, 'could not end the access at github')
    }
  }
  return false
}

async function readWith(client: GithubClient, token: string) {
  const signal = AbortSignal.timeout(READING_MS)
  const account = await client.account(token, signal)
  const listed = await client.repositories(account.login, token, signal)
  const { chosen, ...counts } = chooseRepositories(listed, MAX_REPOSITORIES)

  const read: Repository[] = []
  let unreadable = 0
  let { empty } = counts
  const waiting = [...chosen]
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const languages = await client.languages(account.login, next.name, token, signal)
      if (!languages) unreadable++
      else if (!Object.keys(languages).length) empty++
      else read.push({ ...next, languages, url: client.repositoryUrl(account.login, next.name) })
    }
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work))
  } finally {
    // After an error the others have nothing left to do.
    waiting.length = 0
  }
  return readGithubAccount(account, { read, unreadable, ...counts, empty }, new Date())
}
