/**
 * A request that did not work out. `shown` is what the server had to say
 * to the person, or null when it said nothing fit to show.
 */
export class PostFailed extends Error {
  constructor(
    readonly status: number,
    readonly shown: string | null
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
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      ...(match ? { 'X-XSRF-TOKEN': decodeURIComponent(match[1]) } : {}),
    },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) {
    const details = await response.json().catch(() => null)
    const { status } = response
    const said = details?.message ?? details?.errors?.[0]?.message
    const error = details?.error ?? (status === 429 ? details?.errors?.[0]?.message : null)
    const shown = typeof error === 'string' ? error : null
    if (typeof said === 'string' && status !== 500) throw new Refused(status, shown, said)
    throw new PostFailed(status, shown)
  }
  return (await response.json()) as T
}
