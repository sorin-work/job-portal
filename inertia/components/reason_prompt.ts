/**
 * Asks for the reason of a moderation action. Returns null when cancelled.
 */
export function askReason(question: string): string | null {
  const reason = window.prompt(question)
  if (reason === null) return null
  const trimmed = reason.trim()
  if (trimmed.length < 3) {
    window.alert('Please give a reason of at least three characters.')
    return null
  }
  return trimmed
}
