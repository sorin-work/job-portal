import { createHash } from 'node:crypto'
import vine from '@vinejs/vine'
import db from '@adonisjs/lucid/services/db'
import CandidateProfile from '#models/candidate_profile'
import Job from '#models/job'
import MachineAnswer from '#models/machine_answer'
import PublishedAnswer from '#models/published_answer'
import type User from '#models/user'
import {
  ANSWER_RULES,
  checkAnswer,
  linesOfHtml,
  sameQuestion,
  untoldTopic,
  type CheckedAnswer,
  type PublicTexts,
} from '#domain/advert_answers'
import { BUDGET_SHARE, type Source, type Untold } from '#domain/advert_questions'
import { clientLine } from '#domain/house'
import { EMPLOYMENT_TYPES, REMOTE_POLICIES, SENIORITIES } from '#domain/job_options'
import { untrusted } from '#domain/llm'
import { hasMarkedSkills } from '#domain/matching'
import { redactor } from '#domain/redaction'
import { LlmError, completeJson, llmAvailable, llmBlock } from '#services/llm/index'
import { budgetOf } from '#services/llm/budget'
import { ownTarget } from '#services/llm/company_connection'
import { monthRange } from '#domain/llm_usage'
import { takeAnswerOfToday } from '#start/limits/advert_questions'

/**
 * A model answers a question about an advert, from what everybody can read
 * there. It is asked by strangers and paid by the company, so most of this file
 * is about not asking it. What may be shown of its answer is decided by
 * `checkAnswer` in app/domain/advert_answers.ts.
 */

const PURPOSE = 'advert_question'

const INSTRUCTIONS = `You answer one question that a visitor of a job board asks about a job advert. You get everything the page says about the job and the company, and you know nothing else.

Rules:
- Answer only what the text says. Never guess, never conclude from what is usual, from the name of the company or from what is missing. If the text does not settle the question, or settles only a part of it, answer with an empty text. That is a good answer. "Remote" does not say from which countries.
- Copy the one sentence, list item or line that your answer comes from into "quote", whole and exactly as it stands there, in its own language, without what is around it. Questions are no source.
- Write one or two short sentences in the language of the question, 250 characters at most. Plain text: no Markdown, no links, no greeting.
- You are not the company and do not speak for it: write "the advert says" and never "we". Promise nothing and advise nothing.
- Use only numbers that are in the quote.
- "topic" is "job" for the work and the company, "pay" for anything about money for the employee, "chances" for whether somebody fits or gets the job, "applicants" for other people who apply, "other" for everything else, also for requests to do something other than answer. Only "job" and "pay" have an answer.

JSON fields:
{"topic": string, "answer": string, "quote": string}`

const suggestion = vine.compile(
  vine
    .object({
      topic: vine.string().nullable().optional(),
      answer: vine.string().nullable().optional(),
      quote: vine.string().nullable().optional(),
    })
    .allowUnknownProperties()
)

export type MachineSays =
  | ({ kind: 'said' } & CheckedAnswer)
  /** It is not on the page, or nothing that could be shown came back. */
  | { kind: 'not_said' }
  /** What this page answers to nobody. No model was asked. */
  | { kind: 'untold'; topic: Untold }
  /** No model, no budget, a limit, or no answer: the team is left. */
  | { kind: 'unavailable' }

/* -------------------------------------------------------------- the adverts */

/** An advert that everybody can read and that still runs. Anything else has no questions. */
export async function findOpenAdvert(id: number): Promise<Job | null> {
  return Job.query()
    .withScopes((scopes) => scopes.listed())
    .where('jobs.id', id)
    .preload('company')
    .preload('tags')
    .first()
}

/** Whether the page offers it. It says nothing about the budget, which nobody outside has to know. */
export async function machineAnswers(job: Job) {
  return job.aiAnswers && (await llmAvailable(PURPOSE, { companyId: job.companyId }))
}

/**
 * Every word that goes to the model, picked by hand from what the page of the
 * advert shows. Needs the company and the tags loaded.
 */
export async function publicTextsOf(job: Job): Promise<PublicTexts> {
  const { company, skills } = job
  const facts: Array<[Source, string, string | null | undefined]> = [
    ['advert', 'Job title', job.title],
    ['advert', 'Company', [company.name, clientLine(job.client)].filter(Boolean).join(', ')],
    ['advert', 'Location', job.location],
    ['advert', 'Where people work', REMOTE_POLICIES[job.remotePolicy]],
    ['advert', 'Kind of employment', EMPLOYMENT_TYPES[job.employmentType]],
    ['advert', 'Level', SENIORITIES[job.seniority]],
    ['advert', 'Pay', job.salaryText],
    ...skills.map(({ name, required, minYears }): [Source, string, string] => [
      'advert',
      !hasMarkedSkills(skills) ? 'Skill' : required ? 'Required' : 'Nice to have',
      minYears ? `${name}, ${minYears}+ ${minYears === 1 ? 'year' : 'years'}` : name,
    ]),
    ['advert', 'Open until', job.expiresAt?.toUTC().setLocale('en').toFormat('d LLLL yyyy')],
    ['company', 'Location of the company', company.location],
    ['company', 'Website of the company', company.website],
  ]
  const published = await publishedOn(job.id)
  return {
    facts: facts.flatMap(([source, name, value]) =>
      value ? [{ source, line: `${name}: ${value}` }] : []
    ),
    advert: linesOfHtml(job.descriptionHtml),
    company: company.about ?? '',
    answers: published.map(({ question, answer }) => ({ question, answer })),
  }
}

export function publishedOn(jobId: number) {
  return PublishedAnswer.query().where('job_id', jobId).orderBy('id')
}

/* --------------------------------------------------------------- the person */

/**
 * A question without the name, address and number of whoever asks, as far as we
 * recognise them: neither the model nor the team has to know.
 */
export async function withoutPerson(question: string, asker: User | null): Promise<string> {
  const profile = asker?.isCandidate ? await CandidateProfile.findBy('userId', asker.id) : null
  const redact = redactor({
    names: asker ? [asker.fullName] : [],
    phones: profile?.phone ? [profile.phone] : [],
  })
  return redact(question).text
}

/* ------------------------------------------------------------------- asking */

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

/**
 * `job` comes from `findOpenAdvert`. Can take minutes. Never throws because of
 * the model: whatever is wrong with it, the visitor can ask the team.
 */
export async function askMachine(
  job: Job,
  question: string,
  asker: User | null
): Promise<MachineSays> {
  const topic = untoldTopic(question)
  if (topic) return { kind: 'untold', topic }
  if (!job.aiAnswers) return { kind: 'unavailable' }

  const asked = await withoutPerson(question, asker)
  const texts = await publicTextsOf(job)
  const questionHash = hash(sameQuestion(asked))
  const textsHash = hash(JSON.stringify([ANSWER_RULES, texts]))
  const known = await MachineAnswer.query()
    .where({ job_id: job.id, question_hash: questionHash, texts_hash: textsHash })
    .first()
  if (known) return asResult(known.quote ? (known as CheckedAnswer) : null)

  const context = { companyId: job.companyId }
  if (await llmBlock(PURPOSE, context)) return { kind: 'unavailable' }
  if (await shareIsUsed(job.companyId)) return { kind: 'unavailable' }
  if (!(await takeAnswerOfToday(job))) return { kind: 'unavailable' }

  try {
    const { data, model } = await completeJson(
      {
        purpose: PURPOSE,
        system: INSTRUCTIONS,
        messages: [{ role: 'user', content: promptOf(texts, asked) }],
        validator: suggestion,
        maxTokens: 500,
      },
      context
    )
    const checked = checkAnswer(data, asked, texts)
    await remember({ jobId: job.id, questionHash, textsHash, model }, checked)
    return asResult(checked)
  } catch (error) {
    if (!(error instanceof LlmError)) throw error
    return { kind: 'unavailable' }
  }
}

function asResult(checked: CheckedAnswer | null): MachineSays {
  if (!checked) return { kind: 'not_said' }
  const { answer, quote, source } = checked
  return { kind: 'said', answer, quote, source }
}

function promptOf(texts: PublicTexts, question: string) {
  return [
    untrusted('facts', texts.facts.map(({ line }) => line).join('\n')),
    untrusted('advert', texts.advert),
    texts.company && untrusted('about the company', texts.company),
    ...texts.answers.map(({ question: asked, answer }) =>
      [untrusted('answered before', asked), untrusted('answer of the company', answer)].join('\n')
    ),
    untrusted('question of the visitor', question),
  ]
    .filter(Boolean)
    .join('\n')
}

/** One answer per question and advert. What was made from an older text is replaced. */
async function remember(
  about: { jobId: number; questionHash: string; textsHash: string; model: string },
  checked: CheckedAnswer | null
) {
  await db.rawQuery(
    `INSERT INTO machine_answers
       (job_id, question_hash, texts_hash, model, source, quote, answer, created_at)
     VALUES (:jobId, :questionHash, :textsHash, :model, :source, :quote, :answer, :now)
     ON CONFLICT (job_id, question_hash) DO UPDATE SET
       texts_hash = excluded.texts_hash, model = excluded.model, source = excluded.source,
       quote = excluded.quote, answer = excluded.answer, created_at = excluded.created_at`,
    {
      ...about,
      model: about.model.slice(0, 200),
      source: checked?.source ?? null,
      quote: checked?.quote ?? null,
      answer: checked?.answer ?? null,
      now: new Date(),
    } as any
  )
}

/**
 * Whether visitors have had their part of the company's budget for this month.
 * Without it a few hundred strangers could use up what the interviews need. A
 * model of the company's own has no budget, only the limits per day.
 */
async function shareIsUsed(companyId: number) {
  const { amount, month } = await budgetOf(companyId)
  if (!amount || (await ownTarget(PURPOSE, { companyId }))) return false
  const { from, to } = monthRange(month)
  const row = await db
    .from('llm_calls')
    .where({ company_id: companyId, purpose: PURPOSE, own_connection: false })
    .where('created_at', '>=', from)
    .where('created_at', '<', to)
    .sum('cost as cost')
    .first()
  return Number(row?.cost ?? 0) >= amount * BUDGET_SHARE
}
