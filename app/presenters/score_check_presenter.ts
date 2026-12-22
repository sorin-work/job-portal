import type ScoreCheck from '#models/score_check'
import { checkReport } from '#domain/score_check'

export function serializeCheck(check: ScoreCheck) {
  return {
    id: check.id,
    startedAt: check.createdAt.toISO()!,
    finished: check.finishedAt !== null,
    problem: check.problem,
    model: check.model,
    connectionName: check.connectionName,
    /** Enough to see whether two runs had the same prompt. */
    prompt: check.promptHash.slice(0, 8),
    setVersion: check.setVersion,
    redacted: check.redacted,
    transcripts: check.transcripts,
    questions: check.questions,
    answered: check.results.length,
    report: checkReport(check.results),
  }
}

export type SerializedCheck = ReturnType<typeof serializeCheck>
