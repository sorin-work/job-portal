import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import LlmCall from '#models/llm_call'
import type { LlmPurpose, LlmUsage } from '#domain/llm'
import { callCost } from '#domain/llm_usage'
import { noticeBudget } from '#services/llm/budget'
import type { LlmTarget } from '#services/llm/types'

/** So that a month can be compared with the same one a year before. */
const KEEP_MONTHS = 13

/**
 * Counts one request to a model. The price is that of the moment, so a new
 * price does not change what is past. The answer is there already and
 * somebody is waiting for it: a failure is logged and not thrown.
 */
export async function recordCall(call: {
  purpose: LlmPurpose
  companyId?: number | null
  target: LlmTarget
  /** Fingerprint of what the model was told, for calls that have instructions. */
  instructions?: string
  /** `answered`, or the reason of an LlmFailed. */
  outcome: string
  /** Null, or null inside, when the server did not say. */
  usage: LlmUsage | null
  durationMs: number
}) {
  const { target } = call
  const companyId = call.companyId ?? null
  const usage = call.usage ?? { inputTokens: null, outputTokens: null }
  try {
    const { cost } = await LlmCall.create({
      purpose: call.purpose,
      companyId,
      ownConnection: target.own,
      connectionId: typeof target.id === 'number' ? target.id : null,
      connectionName: target.name,
      model: target.model,
      instructions: call.instructions ?? null,
      ...usage,
      durationMs: call.durationMs,
      outcome: call.outcome,
      cost: callCost(usage, target),
    })
    if (companyId && !target.own && cost) await noticeBudget(companyId)
  } catch (error) {
    logger.error({ err: error, purpose: call.purpose }, 'could not count an llm call')
  }
}

/** For the scheduler. */
export async function deleteOldCalls(now: DateTime = DateTime.utc()) {
  const [deleted] = await LlmCall.query()
    .where('created_at', '<', now.startOf('month').minus({ months: KEEP_MONTHS }).toJSDate())
    .delete()
  return Number(deleted)
}
