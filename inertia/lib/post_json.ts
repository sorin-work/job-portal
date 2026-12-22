/**
 * A request that did not work out. `shown` is what the server had to say
 * to the person, or null when it said nothing fit to show.
 */
export class PostFailed extends Error {
  constructor(
    readonly status: number,
    readonly shown: string | null,
    /** The whole answer, for a page that knows what else is in it. */
    readonly details: unknown = null
  ) {
    super(`Request failed with ${status}`)
  }
}

/** The server refused; `message` is its own explanation and can be shown. */
export class Refused extends PostFailed {
  constructor(status: number, shown: string | null, message: string) {
    super(status, shown)
    this.message = message
  }
}

/**
 * A JSON POST outside Inertia (for small helpers like the Markdown
 * preview). Sends the XSRF token the way Inertia's own requests do.
 */
export async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await post(url, JSON.stringify(body), signal, 'application/json')
  return (await response.json()) as T
}

/** The same with a file. The browser writes the content type of a form. */
export async function postForm<T>(url: string, body: FormData, signal?: AbortSignal): Promise<T> {
  const response = await post(url, body, signal)
  return (await response.json()) as T
}

/** The same with a part of a file as the body and nothing around it. */
export async function postBytes<T>(url: string, body: Blob, signal?: AbortSignal): Promise<T> {
  const response = await post(url, body, signal, 'application/octet-stream')
  return (await response.json()) as T
}

/** The same for an answer that is a file. */
export async function postForFile(url: string, body: unknown, signal?: AbortSignal) {
  const response = await post(url, JSON.stringify(body), signal, 'application/json')
  return response.arrayBuffer()
}

async function post(url: string, body: BodyInit, signal?: AbortSignal, type?: string) {
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(type ? { 'Content-Type': type } : {}),
      ...(match ? { 'X-XSRF-TOKEN': decodeURIComponent(match[1]) } : {}),
    },
    body,
    signal,
  })
  if (!response.ok) {
    const details = await response.json().catch(() => null)
    const { status } = response
    const said = details?.message ?? details?.errors?.[0]?.message
    const error = details?.error ?? (status === 429 ? details?.errors?.[0]?.message : null)
    const shown = typeof error === 'string' ? error : null
    if (typeof said === 'string' && status !== 500) throw new Refused(status, shown, said)
    throw new PostFailed(status, shown, details)
  }
  return response
}
