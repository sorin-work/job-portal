import type Application from '#models/application'
import { SCORING_BLOCKS, scorecardStatus } from '#domain/scorecard'
import { llmAvailable } from '#services/llm/index'
import {
  blockOf,
  findScorecard,
  isAskedFor,
  isCurrent,
  isRunning,
  problemOf,
  triesOf,
} from '#services/scorecard_service'

/**
 * The scorecard on the team's page. The candidate's pages have none of it;
 * docs/scorecards.md says why.
 */
export async function scorecardForEmployer(application: Application) {
  const found = await findScorecard(application.id)
  if (!found) return null
  const { interview, card } = found
  const block = blockOf(interview)
  const available = await llmAvailable('scoring')
  const status = scorecardStatus({
    interview: interview.status,
    block,
    modelAvailable: available,
    card: isCurrent(card, interview) ? 'current' : card?.topics ? 'old' : 'none',
    running: isRunning(card) || (await isAskedFor(interview)),
    tries: triesOf(card, interview),
  })
  if (!status) return null

  // Nobody reads along while the candidate is writing.
  const readable = card?.topics && status !== 'continued' && status !== 'unscored'
  return {
    status,
    canScore: available && block === null && status !== 'running',
    note: status === 'unscored' ? SCORING_BLOCKS.terms : null,
    problem: problemOf(card, interview),
    nextTryAt: status === 'retrying' ? (card?.nextTryAt?.toISO() ?? null) : null,
    card: readable
      ? {
          current: isCurrent(card, interview),
          model: card.model,
          scoredAt: card.scoredAt!.toISO()!,
          topics: card.topics!.map((topic, index) => {
            const correction = card.corrections.find((row) => row.topic === index)
            return {
              ...topic,
              correction: correction
                ? {
                    score: correction.score,
                    reason: correction.reason,
                    by: correction.correctedBy?.fullName ?? 'Former member',
                    at: correction.correctedAt.toISO()!,
                    beforeScoring: correction.correctedAt < card.scoredAt!,
                  }
                : null,
            }
          }),
        }
      : null,
  }
}
