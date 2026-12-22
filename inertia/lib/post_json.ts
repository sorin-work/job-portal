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
    const shown = details?.error ?? (response.status === 429 ? details?.errors?.[0]?.message : null)
    throw new PostFailed(response.status, typeof shown === 'string' ? shown : null)
  }
  return (await response.json()) as T
}
