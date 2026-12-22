import { Exception } from '@adonisjs/core/exceptions'
import type { LlmUsage } from '#domain/llm'

/**
 * What can go wrong with a model. Every `message` is safe to show to anyone,
 * a candidate included. `retryable` says whether trying again can help.
 */
export abstract class LlmError extends Exception {
  static status = 503
  abstract readonly retryable: boolean
}

/** Nothing is set up for this purpose, or what is set up is switched off. */
export class LlmUnavailable extends LlmError {
  static code = 'E_LLM_UNAVAILABLE'
  readonly retryable = false

  constructor(message = 'This needs an AI model, and none is set up right now.') {
    super(message)
  }
}

/**
 * There is a model, but the company has used up its budget for this month.
 * Like LlmUnavailable it means that no model was asked, so whoever handles
 * that one handles this one too.
 */
export class LlmBudgetReached extends LlmUnavailable {
  static code = 'E_LLM_BUDGET_REACHED'

  constructor() {
    super(
      'The AI budget of your company for this month is used up. The owners can see more under Company, AI usage.'
    )
  }
}

const REASONS = {
  timeout: ['The AI model took too long to answer. Please try again.', true],
  busy: ['The AI model is busy right now. Please try again in a moment.', true],
  unreachable: ['The AI model cannot be reached right now. Please try again later.', true],
  empty: ['The AI model gave no answer. Please try again.', true],
  setup: ['The AI model is not set up correctly. Please tell the people who run this site.', false],
  rejected: ['The AI model did not accept this request.', false],
  token_limit: ['The AI model ran out of room before it finished its answer.', false],
  refused: ['The AI model declined to answer this.', false],
} as const satisfies Record<string, readonly [string, boolean]>

export type LlmFailureReason = keyof typeof REASONS

/** The model was asked and there is no usable answer. */
export class LlmFailed extends LlmError {
  static code = 'E_LLM_FAILED'
  readonly retryable: boolean
  readonly reason: LlmFailureReason
  readonly httpStatus: number | null
  /** What the server counted before it failed: thinking is paid for as well. */
  readonly usage: LlmUsage | null
  #detail: string | null
  #retryAfterMs: number | null

  constructor(
    reason: LlmFailureReason,
    options: {
      detail?: string
      httpStatus?: number
      retryAfterMs?: number | null
      usage?: LlmUsage
    } = {}
  ) {
    super(REASONS[reason][0])
    this.reason = reason
    this.retryable = REASONS[reason][1]
    this.httpStatus = options.httpStatus ?? null
    this.usage = options.usage ?? null
    this.#detail = options.detail ?? null
    this.#retryAfterMs = options.retryAfterMs ?? null
  }

  /**
   * What the server said, for the admin who set it up. It can quote the
   * prompt, so it is private: loggers that copy an error's fields miss it.
   */
  get detail() {
    return this.#detail
  }

  /** Set when an immediate second try is worth it. */
  get retryAfterMs() {
    return this.#retryAfterMs
  }
}

/** Two answers in a row were not the JSON that was asked for. */
export class LlmBadAnswer extends LlmError {
  static code = 'E_LLM_BAD_ANSWER'
  readonly retryable = true

  constructor() {
    super('The AI model gave an answer that could not be used. Please try again.')
  }
}
