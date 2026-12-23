import type { ListedRepository } from '#domain/github_profile'

/**
 * The few calls to GitHub this app makes, over plain HTTP. See
 * https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
 * and https://docs.github.com/en/rest.
 *
 * No scope is ever asked for: that gives read access to what is public and to
 * nothing else.
 */

/** Pinned, so that a new version cannot change what is read below. */
const API_VERSION = '2026-03-10'

export type GithubReason =
  /** The code is used up, too old, or not ours. Connecting again helps. */
  | 'expired'
  /** GitHub refuses this app: wrong secret, wrong return address. */
  | 'setup'
  /** The person has to confirm their address at GitHub first. */
  | 'email'
  /** The access was taken away while we were reading. */
  | 'withdrawn'
  | 'limited'
  | 'unreachable'

const MESSAGES: Record<GithubReason, string> = {
  expired: 'The connection to GitHub took too long or was used already. Please connect again.',
  setup:
    'GitHub does not accept this site at the moment. That is for the people who run it to repair.',
  email: 'GitHub wants you to confirm your email address there first.',
  withdrawn:
    'The access was withdrawn at GitHub while your repositories were being read. Connect again if you still want suggestions.',
  limited: 'GitHub has had too many requests for your account. Please connect again in an hour.',
  unreachable: 'GitHub did not answer. Please connect again in a few minutes.',
}

export class GithubError extends Error {
  constructor(
    readonly reason: GithubReason,
    /** For the log: a status or one of GitHub's codes, never its text. */
    readonly detail: string
  ) {
    super(MESSAGES[reason])
  }
}

export type GithubOptions = {
  clientId: string
  clientSecret: string
  /** https://github.com, or a GitHub Enterprise Server. */
  webUrl: string
  apiUrl: string
  timeoutMs?: number
}

export type GithubAccount = { id: number; login: string; url: string; website: string | null }

type Answer = { status: number; headers: Headers; body: any }

/** What GitHub allows in names; anything else is not put into an address. */
const LOGIN = /^[a-z\d][a-z\d_-]{0,99}$/i
const REPOSITORY = /^[\w.-]{1,100}$/

const PER_PAGE = 100
/** The most recently changed ones are first, so what is missing is the oldest. */
const MAX_PAGES = 5

export class GithubClient {
  #options: GithubOptions

  constructor(options: GithubOptions) {
    this.#options = options
  }

  /** Where the browser goes to ask the person. `challenge` is the PKCE one. */
  authorizeUrl(input: { state: string; challenge: string; redirectUri: string }) {
    const url = new URL(`${this.#options.webUrl}/login/oauth/authorize`)
    url.search = new URLSearchParams({
      client_id: this.#options.clientId,
      redirect_uri: input.redirectUri,
      state: input.state,
      code_challenge: input.challenge,
      code_challenge_method: 'S256',
      // Somebody else may be signed in at GitHub on a shared computer.
      prompt: 'select_account',
      allow_signup: 'false',
    }).toString()
    return url.href
  }

  /** Errors come with status 200 and a code in the body. */
  async exchange(input: { code: string; verifier: string; redirectUri: string }): Promise<string> {
    const { status, body } = await this.#send(`${this.#options.webUrl}/login/oauth/access_token`, {
      method: 'POST',
      headers: { 'accept': 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: this.#options.clientId,
        client_secret: this.#options.clientSecret,
        code: input.code,
        code_verifier: input.verifier,
        redirect_uri: input.redirectUri,
      }),
    })
    if (typeof body?.access_token === 'string' && body.access_token) return body.access_token
    const code = String(body?.error ?? status).slice(0, 60)
    if (code === 'bad_verification_code') throw new GithubError('expired', code)
    if (code === 'unverified_user_email') throw new GithubError('email', code)
    throw new GithubError(status >= 500 || status === 429 ? 'unreachable' : 'setup', code)
  }

  /** Whose token it is. Name, email and everything else about them is not read. */
  async account(token: string, signal?: AbortSignal): Promise<GithubAccount> {
    const { body } = await this.#get('/user', token, signal)
    const { id, login, blog } = body ?? {}
    if (!Number.isSafeInteger(id) || typeof login !== 'string' || !LOGIN.test(login)) {
      throw new GithubError('unreachable', 'an odd account')
    }
    return {
      id,
      login,
      url: `${this.#options.webUrl}/${login}`,
      website: typeof blog === 'string' ? blog : null,
    }
  }

  /**
   * The public repositories that belong to the account itself, the latest
   * changes first. This list has no private ones, whatever the token may do.
   */
  async repositories(login: string, token: string, signal?: AbortSignal) {
    const repositories: ListedRepository[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = `type=owner&sort=pushed&direction=desc&per_page=${PER_PAGE}&page=${page}`
      const { body, headers } = await this.#get(`/users/${login}/repos?${query}`, token, signal)
      if (!Array.isArray(body)) throw new GithubError('unreachable', 'an odd list')
      repositories.push(...body.flatMap((one) => toRepository(one) ?? []))
      // The header says whether there is more; its address is not followed,
      // because the token goes only where we decide.
      if (!/rel="?next"?/.test(headers.get('link') ?? '')) break
    }
    return repositories
  }

  /** Null when there is no answer for this one: renamed, blocked, gone. */
  async languages(login: string, name: string, token: string, signal?: AbortSignal) {
    let answer: Answer
    try {
      const path = `/repos/${login}/${encodeURIComponent(name)}/languages`
      answer = await this.#get(path, token, signal)
    } catch (error) {
      if (error instanceof RefusedByGithub) return null
      throw error
    }
    const body: unknown = answer.body
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
    return Object.fromEntries(
      Object.entries(body).filter(
        (entry): entry is [string, number] => Number.isSafeInteger(entry[1]) && entry[1] > 0
      )
    )
  }

  repositoryUrl(login: string, name: string) {
    return `${this.#options.webUrl}/${login}/${encodeURIComponent(name)}`
  }

  /**
   * Ends the access: this token, any other this app may have, and its line in
   * the person's settings at GitHub.
   */
  async withdraw(token: string) {
    const { clientId, clientSecret, apiUrl } = this.#options
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
    const { status } = await this.#send(
      `${apiUrl}/applications/${encodeURIComponent(clientId)}/grant`,
      {
        method: 'DELETE',
        headers: { ...this.#apiHeaders(`Basic ${basic}`), 'content-type': 'application/json' },
        body: JSON.stringify({ access_token: token }),
      }
    )
    // 404: the person was faster.
    if (status !== 204 && status !== 404) throw new GithubError('unreachable', String(status))
  }

  #apiHeaders(authorization: string) {
    return {
      authorization,
      'accept': 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
    }
  }

  async #get(path: string, token: string, signal?: AbortSignal): Promise<Answer> {
    const request = () =>
      this.#send(
        `${this.#options.apiUrl}${path}`,
        { headers: this.#apiHeaders(`Bearer ${token}`) },
        signal
      )
    let answer: Answer | null = null
    try {
      answer = await request()
    } catch (error) {
      if (signal?.aborted) throw error
    }
    // Once more, because one of a hundred requests may well go wrong.
    if (!answer || answer.status >= 500) answer = await request()

    const { status, headers, body } = answer
    if (status === 200) return answer
    if (status === 401) throw new GithubError('withdrawn', '401')
    if (status === 429 || (status === 403 && isLimit(headers, body))) {
      throw new GithubError('limited', String(status))
    }
    if (status === 410) throw new GithubError('setup', `api version ${API_VERSION}`)
    if (status >= 500) throw new GithubError('unreachable', String(status))
    throw new RefusedByGithub('unreachable', String(status))
  }

  async #send(url: string, init: RequestInit, signal?: AbortSignal): Promise<Answer> {
    const timeout = AbortSignal.timeout(this.#options.timeoutMs ?? 8000)
    try {
      const response = await fetch(url, {
        ...init,
        // GitHub refuses requests without one.
        headers: { ...init.headers, 'user-agent': 'job-portal' },
        // Secrets and tokens do not follow anybody to another address.
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      const text = await response.text()
      return { status: response.status, headers: response.headers, body: parse(text) }
    } catch (error) {
      throw new GithubError('unreachable', (error as Error).name)
    }
  }
}

/** An answer about one thing only: 403, 404 or 451 for a single repository. */
class RefusedByGithub extends GithubError {}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** 403 is both "too many requests" and "not this repository". */
function isLimit(headers: Headers, body: any) {
  return (
    headers.get('x-ratelimit-remaining') === '0' ||
    headers.has('retry-after') ||
    /rate limit/i.test(String(body?.message ?? ''))
  )
}

function toRepository(from: any): ListedRepository | null {
  if (typeof from?.name !== 'string' || !REPOSITORY.test(from.name)) return null
  if (from.private === true) return null
  const created = new Date(from.created_at ?? Number.NaN)
  const pushed = new Date(from.pushed_at ?? Number.NaN)
  if (Number.isNaN(created.getTime())) return null
  return {
    name: from.name,
    fork: from.fork === true,
    mirror: !!from.mirror_url,
    empty: from.size === 0 || Number.isNaN(pushed.getTime()),
    createdAt: created,
    pushedAt: Number.isNaN(pushed.getTime()) ? created : pushed,
  }
}
