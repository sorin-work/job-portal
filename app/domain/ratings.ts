/**
 * The team's view of a set of scores (1 to 5): the average with one
 * decimal, how many people rated, and whether they disagree by more than two
 * points, which is worth a conversation.
 */
export function summariseRatings(scores: number[]) {
  if (scores.length === 0) return { average: null, count: 0, split: false }
  const sum = scores.reduce((a, b) => a + b, 0)
  return {
    average: Math.round((sum / scores.length) * 10) / 10,
    count: scores.length,
    split: Math.max(...scores) - Math.min(...scores) > 2,
  }
}
