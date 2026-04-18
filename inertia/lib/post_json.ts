/**
 * A JSON POST outside Inertia (for small helpers like the Markdown
 * preview). Sends the XSRF token the way Inertia's own requests do.
 */
export async function postJson<T>(url: string, body: unknown): Promise<T> {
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
  })
  if (!response.ok) throw new Error(`Request failed with ${response.status}`)
  return (await response.json()) as T
}
