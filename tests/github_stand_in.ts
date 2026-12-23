import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * A server on this machine that answers like the parts of GitHub the app
 * talks to, written after their documentation. No test reaches the real one.
 */

export const CLIENT = { id: 'Ov23test', secret: 'client-secret' }

export type StandInRepository = {
  name: string
  languages?: Record<string, number>
  created?: string
  pushed?: string | null
  /** Answers this status when asked for the languages. */
  status?: number
  [field: string]: unknown
}

type Call = {
  method: string
  path: string
  headers: IncomingMessage['headers']
  body: any
}
/** Answers a request itself, or returns false to leave it to the stand-in. */
type Intercept = (call: Call, response: ServerResponse) => boolean

export async function githubStandIn() {
  const state = {
    account: { id: 583231, login: 'mara-codes', blog: '' as string | null },
    repositories: [] as StandInRepository[],
    calls: [] as Call[],
    intercept: null as Intercept | null,
    /** Codes that were handed out, with the PKCE challenge they belong to. */
    codes: new Map<string, string>(),
    tokens: new Set<string>(),
  }
  let counter = 0
  let base = ''

  const server = createServer(async (request, response) => {
    let text = ''
    for await (const chunk of request) text += chunk
    const url = new URL(request.url!, base)
    const { headers } = request
    const call: Call = {
      method: request.method!,
      path: url.pathname + url.search,
      headers,
      body: text ? JSON.parse(text) : null,
    }
    state.calls.push(call)
    if (state.intercept?.(call, response)) return

    const answer = (status: number, body?: unknown, more: Record<string, string> = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...more })
      response.end(body === undefined ? undefined : JSON.stringify(body))
    }

    if (url.pathname === '/login/oauth/authorize') {
      // The person presses "Authorize" at once.
      const back = new URL(url.searchParams.get('redirect_uri')!)
      back.searchParams.set('code', give(url.searchParams.get('code_challenge')!))
      back.searchParams.set('state', url.searchParams.get('state')!)
      response.writeHead(302, { location: back.href })
      return response.end()
    }
    if (url.pathname === '/login/oauth/access_token') {
      const { client_id: id, client_secret: secret, code, code_verifier: verifier } = call.body
      if (id !== CLIENT.id || secret !== CLIENT.secret) {
        return answer(200, { error: 'incorrect_client_credentials' })
      }
      const challenge = createHash('sha256').update(String(verifier)).digest('base64url')
      if (state.codes.get(code) !== challenge) {
        return answer(200, { error: 'bad_verification_code', error_description: 'Do not show me.' })
      }
      state.codes.delete(code)
      const token = `gho_${++counter}`
      state.tokens.add(token)
      return answer(200, { access_token: token, scope: '', token_type: 'bearer' })
    }

    if (!headers['user-agent']) return answer(403, { message: 'User-Agent required' })
    if (url.pathname === `/applications/${CLIENT.id}/grant` && request.method === 'DELETE') {
      const basic = Buffer.from(`${CLIENT.id}:${CLIENT.secret}`).toString('base64')
      if (headers.authorization !== `Basic ${basic}`) return answer(401, {})
      if (!state.tokens.has(call.body.access_token)) return answer(404, {})
      state.tokens.clear()
      return answer(204)
    }

    if (!state.tokens.has(headers.authorization?.replace('Bearer ', '') ?? '')) {
      return answer(401, { message: 'Bad credentials' })
    }
    const { login } = state.account
    if (url.pathname === '/user') {
      return answer(200, { ...state.account, name: 'Mara L', email: 'mara@example.com' })
    }
    if (url.pathname === `/users/${login}/repos`) {
      const size = Number(url.searchParams.get('per_page'))
      const page = Number(url.searchParams.get('page'))
      const shown = state.repositories.slice((page - 1) * size, page * size)
      const more: Record<string, string> =
        state.repositories.length > page * size
          ? { link: `<https://elsewhere.example/?page=${page + 1}>; rel="next"` }
          : {}
      return answer(200, shown.map(listed), more)
    }
    const name = /^\/repos\/[^/]+\/([^/]+)\/languages$/.exec(url.pathname)?.[1]
    const repository = state.repositories.find((one) => one.name === name)
    if (!repository) return answer(404, { message: 'Not Found' })
    if (repository.status)
      return answer(repository.status, { message: 'Repository access blocked' })
    return answer(200, repository.languages ?? {})
  })

  /** A code as GitHub would send it back with. */
  function give(challenge: string) {
    const code = `code${++counter}`
    state.codes.set(code, challenge)
    return code
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    ...{ base, give, state },
    reset() {
      state.account = { id: 583231, login: 'mara-codes', blog: '' }
      state.repositories = []
      state.calls = []
      state.intercept = null
      state.codes.clear()
      state.tokens.clear()
    },
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}

function listed({ name, languages, created, pushed, status, ...fields }: StandInRepository) {
  return {
    name,
    private: false,
    fork: false,
    archived: false,
    mirror_url: null,
    size: 120,
    created_at: created ?? '2020-02-01T10:00:00Z',
    pushed_at: pushed === undefined ? '2026-10-01T10:00:00Z' : pushed,
    ...fields,
  }
}
