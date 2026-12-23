import type Application from '#models/application'
import { SCORING_BLOCKS, scorecardStatus } from '#domain/scorecard'
import { errorOfBlock, llmBlock } from '#services/llm/index'
import {
  blockOf,
  findGeneralScorecard,
  findScorecard,
  isAskedFor,
  isCurrent,
  isRunning,
  modelContext,
  problemOf,
  triesOf,
  type CardOf,
} from '#services/scorecard_service'

/**
 * The scorecard on the team's page. What the candidate reads of it, and when,
 * is in look_again_presenter.ts.
 */
export async function scorecardForEmployer(application: Application) {
  return presentScorecard(await findScorecard(application.id))
}

/**
 * The card of a general interview, for one of the companies that can read it.
 * It can ask for one that is not there, but not for another one: that would
 * change what the others see.
 */
export async function generalScorecardForEmployer(of: CardOf) {
  const scorecard = await presentScorecard(await findGeneralScorecard(of))
  return scorecard && { ...scorecard, canScore: scorecard.canScore && !scorecard.card }
}

async function presentScorecard(found: Awaited<ReturnType<typeof findScorecard>>) {
  if (!found) return null
  const { interview, card } = found
  const block = blockOf(interview)
  const modelBlock = await llmBlock('scoring', modelContext(interview))
  const available = modelBlock !== 'unavailable'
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
    canScore:
      available &&
      block === null &&
      status !== 'running' &&
      // The candidate can read this one.
      !(card?.releasedAt && isCurrent(card, interview)),
    // Said instead of when the next try is: there is none before that.
    paused:
      modelBlock === 'budget' && (status === 'waiting' || status === 'retrying')
        ? `${errorOfBlock(modelBlock).message} The scorecard is made by itself after that.`
        : null,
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
