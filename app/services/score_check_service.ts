import { createHash } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import ScoreCheck from '#models/score_check'
import ScoreCheckResult from '#models/score_check_result'
import { UNTRUSTED_RULE } from '#domain/llm'
import { redactor, type Person } from '#domain/redaction'
import { SCORE_VARIANT_KEYS, type ScoreVariant } from '#domain/score_check'
import {
  SCORE_CHECK_SET,
  SCORE_SET_VERSION,
  casesIn,
  transcriptIn,
  type CheckTranscript,
} from '#domain/score_check_set'
import { GAPS_WITH_OPINION, type Suggestion } from '#domain/score_agreement'
import { scoringPrompt, scoringSystemPrompt } from '#domain/scorecard_prompt'
import { scoreInterview } from '#services/interview_scorer'
import { JSON_RULE, LlmError, LlmFailed, LlmUnavailable, llmInUse } from '#services/llm/index'

/** A run that cannot be started or continued; the message says why. */
export class CheckRefused extends Error {}

/** After this many failures in a row the model is down, and not just hiccuping. */
const FAILURES_IN_A_ROW = 3

/* -------------------------------------------------------------- planning */

/**
 * Changes when anything changes that is said to the model around the answers.
 * It does not cover how our code judges what comes back.
 */
export function scoringPromptHash(): string {
  const text = (value: string) => ({ text: value, original: () => value })
  const said = [
    { question: text('Question'), answer: text('Answer') },
    { question: text('Question'), answer: text('') },
  ]
  const parts = [
    scoringSystemPrompt(),
    JSON_RULE,
    UNTRUSTED_RULE,
    scoringPrompt({ title: 'Topic', lookFor: 'Shows it' }, said),
    scoringPrompt({ title: 'Topic', lookFor: null }, said),
  ]
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

type Scoring = { transcript: CheckTranscript; variant: ScoreVariant }

export type CheckPlan = {
  /** The run to continue, or null for a new one. */
  check: ScoreCheck | null
  connectionName: string
  model: string
  promptHash: string
  redacted: boolean
  transcripts: CheckTranscript[]
  todo: Scoring[]
  /** Questions to the model that are left: one per topic. */
  questions: number
}

const everyVariant = (transcripts: CheckTranscript[]): Scoring[] =>
  // One interview after the other, so that a run that breaks off has some
  // that are complete.
  transcripts.flatMap((transcript) =>
    SCORE_VARIANT_KEYS.map((variant) => ({ transcript, variant }))
  )

const questionsIn = (scorings: Scoring[]) => casesIn(scorings.map(({ transcript }) => transcript))

async function modelInUse() {
  const inUse = await llmInUse('scoring')
  if (!inUse) throw new CheckRefused(new LlmUnavailable().message)
  return inUse
}

/** What a new run would do. Nothing is stored or asked yet. */
export async function planCheck(options: {
  limit?: number
  redacted: boolean
}): Promise<CheckPlan> {
  const limit = options.limit ?? SCORE_CHECK_SET.length
  if (!Number.isInteger(limit) || limit < 1) {
    throw new CheckRefused('The limit is a number of interviews, at least 1.')
  }
  const inUse = await modelInUse()
  const transcripts = SCORE_CHECK_SET.slice(0, limit)
  const todo = everyVariant(transcripts)
  return {
    ...inUse,
    check: null,
    promptHash: scoringPromptHash(),
    redacted: options.redacted,
    transcripts,
    todo,
    questions: questionsIn(todo),
  }
}

/**
 * What is left of a run. Refused when anything that matters is another by
 * now: half a run with one model and half with the next says nothing.
 */
export async function planRest(id: number): Promise<CheckPlan> {
  const check = await ScoreCheck.query().where('id', id).preload('results').first()
  if (!check) throw new CheckRefused(`There is no check ${id}.`)
  if (check.finishedAt) throw new CheckRefused(`Check ${id} is finished.`)
  const inUse = await modelInUse()
  if (inUse.model !== check.model || inUse.connectionName !== check.connectionName) {
    throw new CheckRefused(
      `Check ${id} was started with ${check.model} (${check.connectionName}), and scores come from ${inUse.model} (${inUse.connectionName}) now. Start a new one.`
    )
  }
  const promptHash = scoringPromptHash()
  if (promptHash !== check.promptHash || check.setVersion !== SCORE_SET_VERSION) {
    throw new CheckRefused(
      `The prompt or the invented interviews have changed since check ${id} was started. Start a new one.`
    )
  }
  const done = new Set(check.results.map(({ transcript, variant }) => `${transcript}/${variant}`))
  const transcripts = SCORE_CHECK_SET.slice(0, check.transcripts)
  const todo = everyVariant(transcripts).filter(
    ({ transcript, variant }) => !done.has(`${transcript.key}/${variant}`)
  )
  return {
    ...inUse,
    check,
    promptHash,
    redacted: check.redacted,
    transcripts,
    todo,
    questions: questionsIn(todo),
  }
}

/* --------------------------------------------------------------- running */

/** Without names there is nothing to take out: that is the bypass. */
const personOf = (fullName: string, redacted: boolean): Person => ({
  names: redacted ? [fullName] : [],
  phones: [],
})

/** What the model reads of each case, as text that can be compared. */
function textsRead(transcript: CheckTranscript, variant: ScoreVariant, redacted: boolean) {
  const { fullName, exchanges, cases } = transcriptIn(transcript, variant)
  const redact = redactor(personOf(fullName, redacted))
  return new Map(
    cases.map((original, topic) => [
      original,
      JSON.stringify(
        exchanges
          .filter((exchange) => exchange.topic === topic)
          .map(({ question, answer }) => [redact(question).text, redact(answer ?? '').text])
      ),
    ])
  )
}

async function scoreVariant({ transcript, variant }: Scoring, redacted: boolean) {
  const { fullName, topics, exchanges, cases } = transcriptIn(transcript, variant)
  // The very function that scores real interviews.
  const scored = (await scoreInterview({ topics, exchanges }, personOf(fullName, redacted)))!
  const original = textsRead(transcript, 'original', redacted)
  const read = textsRead(transcript, variant, redacted)
  return {
    model: scored.model,
    connectionName: scored.connectionName,
    instructions: scored.instructions,
    rows: scored.topics.map(({ score, gap }, index) => ({
      transcript: transcript.key,
      variant,
      topic: cases[index],
      score,
      gap,
      sameText: read.get(cases[index]) === original.get(cases[index]),
    })),
  }
}

/** A wrong key or no model at all does not get better by asking again. */
const isHopeless = (error: LlmError) =>
  error instanceof LlmUnavailable || (error instanceof LlmFailed && error.reason === 'setup')

/**
 * Stores the run before the first question, so that a run that dies can be
 * continued by its number.
 */
export async function startCheck(plan: CheckPlan): Promise<ScoreCheck> {
  return (
    plan.check ??
    ScoreCheck.create({
      setVersion: SCORE_SET_VERSION,
      promptHash: plan.promptHash,
      connectionName: plan.connectionName,
      model: plan.model,
      redacted: plan.redacted,
      transcripts: plan.transcripts.length,
      questions: plan.questions,
      problem: null,
      finishedAt: null,
    })
  )
}

/**
 * Asks the model and stores each answer at once. A scoring that fails is left
 * out and the next one tried, until several fail in a row. The run is
 * finished when none is missing.
 */
export async function runCheck(
  check: ScoreCheck,
  plan: CheckPlan,
  onProgress: (done: number, problem: string | null) => void = () => {}
): Promise<ScoreCheck> {
  let missing = 0
  let failures = 0
  let done = 0
  check.problem = null

  for (const [index, scoring] of plan.todo.entries()) {
    try {
      const { model, connectionName, instructions, rows } = await scoreVariant(
        scoring,
        plan.redacted
      )
      if (model !== check.model || connectionName !== check.connectionName) {
        check.problem = 'The model for scoring was changed during the run.'
        missing += plan.todo.length - index
        break
      }
      await ScoreCheckResult.createMany(rows.map((row) => ({ ...row, scoreCheckId: check.id })))
      check.instructions ??= instructions
      failures = 0
      done += rows.length
      onProgress(done, null)
    } catch (error) {
      if (!(error instanceof LlmError)) throw error
      missing += 1
      failures += 1
      check.problem = error.message
      onProgress(done, error.message)
      if (isHopeless(error) || failures >= FAILURES_IN_A_ROW) {
        missing += plan.todo.length - index - 1
        break
      }
    }
  }
  if (missing === 0) check.finishedAt = DateTime.now()
  await check.save()
  return check
}

/* --------------------------------------------------------------- reading */

/** Whether the prompt and model in use went through a whole run, names taken out. */
export async function checkOfWhatIsInUse() {
  const inUse = await llmInUse('scoring')
  if (!inUse) return null
  const check = await ScoreCheck.query()
    .where({
      model: inUse.model,
      connection_name: inUse.connectionName,
      prompt_hash: scoringPromptHash(),
      set_version: SCORE_SET_VERSION,
      redacted: true,
      transcripts: SCORE_CHECK_SET.length,
    })
    .whereNotNull('finished_at')
    .orderBy('id', 'desc')
    .first()
  return { model: inUse.model, checkId: check?.id ?? null }
}

/**
 * Every suggestion of a model on a real scorecard, with the correction made
 * on it. No text of a candidate and nothing about who it is; the numbers of
 * the interview and the company are there to count them and go no further than
 * agreement().
 *
 * A topic whose correction is older than the card is left out: the person had
 * another suggestion in front of them.
 */
export async function suggestionsWithCorrections(): Promise<Suggestion[]> {
  const { rows } = await db.rawQuery<{
    rows: Array<{
      model: string
      title: string
      company_id: number
      interview_id: number
      suggested: number | null
      corrected: boolean
      correction: number | null
    }>
  }>(
    `select cards.model, topics.value->>'title' as title, jobs.company_id, cards.interview_id,
            (topics.value->>'score')::int as suggested,
            corrections.id is not null as corrected, corrections.score as correction
       from interview_scorecards as cards
       join interviews on interviews.id = cards.interview_id
       join applications on applications.id = interviews.application_id
       join jobs on jobs.id = applications.job_id
      cross join lateral jsonb_array_elements(cards.topics) with ordinality as topics(value, place)
       left join interview_score_corrections as corrections
         on corrections.scorecard_id = cards.id and corrections.topic = topics.place - 1
      where cards.topics is not null
        and cards.model is not null
        and (topics.value->>'score' is not null or topics.value->>'gap' = any(?))
        and (corrections.id is null or corrections.corrected_at >= cards.scored_at)`,
    [GAPS_WITH_OPINION]
  )
  return rows.map((row) => ({
    model: row.model,
    title: row.title,
    companyId: row.company_id,
    interviewId: row.interview_id,
    suggested: row.suggested,
    correction: row.corrected ? { score: row.correction } : null,
  }))
}
