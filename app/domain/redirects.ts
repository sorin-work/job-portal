/**
 * Only same-site paths are followed after sign-in. Anything else
 * (absolute URLs, protocol-relative "//host" paths, backslashes that some
 * browsers treat as slashes) falls back to the given default.
 */
export function safeRedirectPath(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2000) {
    return fallback
  }
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return fallback
  }
  return value
}
