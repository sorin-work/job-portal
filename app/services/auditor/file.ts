import { randomInt } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import ScoreCheck from '#models/score_check'
import {
  NOT_RECORDED,
  auditorRange,
  dayText,
  stepAfter,
  type AuditorPeriod,
} from '#domain/auditor_file'
import { toCsv } from '#domain/csv'
import { LLM_PURPOSES, type LlmPurpose } from '#domain/llm'
import { STAGE_LABELS } from '#domain/pipeline'
import { SCORE_VARIANTS, checkReport, describeVariant, points } from '#domain/score_check'
import { ROLE_LABELS } from '#domain/team_rights'
import type { ApplicationStatus } from '#models/application'
import { UNCOUNTED, forgottenIn } from '#services/auditor/forgotten'
import { groupBy } from '#services/auditor/interviews'
import { readme, whatModelsDo, type FileSummary } from '#services/auditor/readme'
import { MODEL_USES, usesInForce } from '#services/auditor/sources'
import type { RecordFile, Suggestion } from '#services/auditor/types'
import { ZipWriter } from '#services/auditor/zip'
import { peopleOf } from '#services/company_people'
import { llmInUse } from '#services/llm/index'

/**
 * The file for an auditor. Read in one transaction that sees one state of the
 * database, and in batches, so that a large company costs time and not memory.
 * Nothing is stored: whoever wants it again makes it again, with the rights
 * they have by then.
 */

/** Applications read at once. */
const BATCH = 300

/** In front of the columns of every file about applicants. */
export const FIRST_COLUMNS = {
  applicant:
    'A number for one person, the same in all files of this ZIP. It means nothing outside of it.',
  advert: 'A number for one advert, in the same way.',
  suggested_on: 'The day the model answered, in UTC.',
  model: `The name of the model, or "${NOT_RECORDED}".`,
  whose_model: "The one of this site, or the company's own.",
  instructions: `What the model was told, by its fingerprint: the text is in the folder "instructions". "${NOT_RECORDED}" on rows from before the app kept it.`,
}

/** Behind them: what people did with the application. */
export const LAST_COLUMNS = {
  next_step:
    'The first move of the application after the suggestion, "none yet" if there was none. It says what came next and not that it came from the suggestion.',
  next_step_on: 'Its day.',
  next_step_by: 'Who moved it.',
  stage_today: 'Where the application stands on the day of this file.',
}

type ApplicationRow = {
  id: number
  candidate_id: number | null
  job_id: number
  status: ApplicationStatus
}

type Step = { application_id: number; to: ApplicationStatus; by: number | null; at: Date }

export async function auditorFile(
  companyId: number,
  period: AuditorPeriod,
  now = new Date()
): Promise<{ zip: Buffer; rows: number }> {
  // The settings, which come from places that take part in no transaction.
  const uses = await usesInForce(companyId)
  const inUse = await llmInUse('scoring')
  const work = (trx: TransactionClientContract) => build(companyId, period, now, uses, inUse, trx)
  const client = db.connection()
  return client.isTransaction
    ? work(client as TransactionClientContract)
    : client.transaction(work, { isolationLevel: 'repeatable read' })
}

async function build(
  companyId: number,
  period: AuditorPeriod,
  now: Date,
  uses: Awaited<ReturnType<typeof usesInForce>>,
  scoringInUse: Awaited<ReturnType<typeof llmInUse>>,
  trx: TransactionClientContract
) {
  const range = auditorRange(period)
  const inPeriod = (at: Date) => at >= range.from && at < range.to
  const zip = new ZipWriter()
  // First in the archive, and written last.
  const readmeEntry = zip.entry('README.txt')
  await zip.add('what-the-models-do.txt', whatModelsDo(uses, now))

  const files = MODEL_USES.flatMap(({ key, record }) =>
    'none' in record ? [] : [{ key, record, rows: 0, changed: 0, out: zip.entry(record.name) }]
  )
  for (const { out, record } of files) await out.write(toCsv(columnsOf(record), []))

  const personOf = await namesWithoutNames(companyId, trx)
  const applicants = numbers()
  const adverts = numbers()
  const siteModels = new Set<string>()
  const instructions = new Set<string>()

  for (const batch of batches(await applicationsOf(companyId, range.to, trx))) {
    const ids = batch.map(({ id }) => id)
    const steps = groupBy(await stepsOf(ids, trx), (step) => step.application_id)
    const byId = new Map(batch.map((row, place) => [row.id, { row, place }]))
    for (const file of files) {
      const found = await file.record.rows(ids, { trx, personOf })
      const rows = found
        .filter(({ at }) => inPeriod(at))
        .sort((a, b) => byId.get(a.applicationId)!.place - byId.get(b.applicationId)!.place)
      if (rows.length === 0) continue
      file.rows += rows.length
      file.changed += rows.filter((row) => row.changed).length
      const lines = rows.map((suggestion) => {
        const { row } = byId.get(suggestion.applicationId)!
        const { by } = suggestion
        if (by.instructions) instructions.add(by.instructions)
        if (by.model && !by.own) siteModels.add(by.model)
        return [
          applicants(row.candidate_id ?? `application ${row.id}`),
          adverts(row.job_id),
          ...firstCells(suggestion),
          ...Object.keys(file.record.columns).map((column) => suggestion.cells[column]),
          ...lastCells(suggestion, row, steps.get(row.id) ?? [], personOf),
        ]
      })
      await file.out.write(withoutHeader(lines))
    }
  }

  const calls = await callsOf(companyId, range, trx)
  for (const call of calls) if (call.instructions) instructions.add(call.instructions)
  await zip.add('models.csv', callsCsv(calls))
  if (scoringInUse) siteModels.add(scoringInUse.model)
  const checks = await checksOf([...siteModels], trx)
  for (const { instructions: told } of checks) if (told) instructions.add(told)
  await zip.add('score-checks.csv', checksCsv(checks))

  const texts = await trx
    .from('llm_instructions')
    .whereIn('fingerprint', [...instructions])
    .orderBy(['purpose', 'fingerprint'])
  for (const row of texts) {
    await zip.add(`instructions/${row.purpose}-${row.fingerprint}.txt`, `${row.text}\n`)
  }

  const forgotten = await forgottenIn(companyId, range, trx)
  const summaries: FileSummary[] = files.map(({ key, record, rows, changed }) => ({
    record,
    rows,
    changed,
    forgotten: forgotten.get(key) ?? 0,
  }))
  await readmeEntry.write(
    readme({
      period,
      now,
      files: summaries,
      checks: checks.length,
      uncounted: forgotten.get(UNCOUNTED) ?? 0,
      columns: { first: FIRST_COLUMNS, last: LAST_COLUMNS },
    })
  )
  const rows = summaries.reduce((sum, file) => sum + file.rows, 0)
  return { zip: await zip.finish(), rows }
}

/* ------------------------------------------------------------- applicants */

/**
 * 1, 2, 3 in the order in which something is first asked for. Applications come
 * in an order drawn by chance, so a number says neither who nor when.
 */
function numbers() {
  const known = new Map<number | string, number>()
  return (thing: number | string) => {
    if (!known.has(thing)) known.set(thing, known.size + 1)
    return known.get(thing)!
  }
}

/** Of accounts that exist, person by person, the people in an order drawn by chance. */
async function applicationsOf(companyId: number, until: Date, trx: TransactionClientContract) {
  const rows: ApplicationRow[] = await trx
    .from('applications')
    .join('jobs', 'jobs.id', 'applications.job_id')
    .where('jobs.company_id', companyId)
    .whereNull('applications.anonymised_at')
    .where('applications.created_at', '<', until)
    .orderBy('applications.id')
    .select('applications.id', 'candidate_id', 'job_id', 'applications.status')
  const people = [...groupBy(rows, (row) => row.candidate_id ?? `application ${row.id}`).values()]
  for (let last = people.length - 1; last > 0; last--) {
    const other = randomInt(last + 1)
    ;[people[last], people[other]] = [people[other], people[last]]
  }
  return people.flat()
}

function* batches<Row>(rows: Row[]) {
  for (let start = 0; start < rows.length; start += BATCH) yield rows.slice(start, start + BATCH)
}

async function stepsOf(ids: number[], trx: TransactionClientContract): Promise<Step[]> {
  return trx
    .from('application_status_changes')
    .whereIn('application_id', ids)
    .orderBy('id')
    .select('application_id', 'to_status as to', 'changed_by_id as by', 'created_at as at')
}

/** Who did something, as a role. The role is that of today: the app does not keep older ones. */
async function namesWithoutNames(companyId: number, trx: TransactionClientContract) {
  const team = await peopleOf(companyId, trx)
  const people = new Map(team.map((person) => [person.id, person]))
  return (userId: number | null) => {
    if (userId === null) return 'somebody whose account is deleted'
    const person = people.get(userId)
    return person
      ? `a person of the team (${ROLE_LABELS[person.role].toLowerCase()})`
      : 'a person who is not in the team any more'
  }
}

/* ------------------------------------------------------------------ lines */

const columnsOf = (record: RecordFile) => [
  ...Object.keys(FIRST_COLUMNS),
  ...Object.keys(record.columns),
  ...Object.keys(LAST_COLUMNS),
]

const withoutHeader = (rows: unknown[][]) => toCsv([], rows).slice('\r\n'.length)

const whose = (own: boolean | null) =>
  own === null ? NOT_RECORDED : own ? "the company's own" : 'the one of this site'

function firstCells({ at, by }: Suggestion) {
  return [dayText(at), by.model ?? NOT_RECORDED, whose(by.own), by.instructions ?? NOT_RECORDED]
}

function lastCells(
  { at }: Suggestion,
  application: ApplicationRow,
  steps: Step[],
  personOf: (id: number | null) => string
) {
  const step = stepAfter(steps, at)
  const byApplicant = step?.by !== null && step?.by === application.candidate_id
  return [
    step ? STAGE_LABELS[step.to] : 'none yet',
    dayText(step?.at ?? null),
    step && (byApplicant ? 'the applicant' : personOf(step.by)),
    STAGE_LABELS[application.status],
  ]
}

/* ----------------------------------------------------- models and checks */

type Calls = {
  purpose: LlmPurpose
  model: string
  own: boolean
  instructions: string | null
  first: Date
  last: Date
  answered: number
  failed: number
}

/** Every model that was asked for the company, also where nothing about a person came of it. */
async function callsOf(
  companyId: number,
  range: { from: Date; to: Date },
  trx: TransactionClientContract
): Promise<Calls[]> {
  const rows = await trx
    .from('llm_calls')
    .where('company_id', companyId)
    .where('created_at', '>=', range.from)
    .where('created_at', '<', range.to)
    .groupBy('purpose', 'model', 'own_connection', 'instructions')
    .select('purpose', 'model', 'own_connection as own', 'instructions')
    .min('created_at as first')
    .max('created_at as last')
    .select(trx.raw("count(*) filter (where outcome = 'answered') as answered"))
    .select(trx.raw("count(*) filter (where outcome <> 'answered') as failed"))
    .orderBy(['purpose', 'first', 'model', 'instructions'])
  return rows.map((row) => ({
    ...row,
    answered: Number(row.answered),
    failed: Number(row.failed),
  }))
}

function callsCsv(calls: Calls[]) {
  return toCsv(
    [
      'used_for',
      'model',
      'whose_model',
      'instructions',
      'first_day',
      'last_day',
      'answers',
      'failures',
    ],
    calls.map((call) => [
      LLM_PURPOSES[call.purpose] ?? call.purpose,
      call.model,
      whose(call.own),
      call.instructions ?? NOT_RECORDED,
      dayText(call.first),
      dayText(call.last),
      call.answered,
      call.failed,
    ])
  )
}

/** Finished checks for bias of these models, whenever they were. Invented interviews only. */
async function checksOf(models: string[], trx: TransactionClientContract) {
  if (models.length === 0) return []
  return ScoreCheck.query({ client: trx })
    .whereIn('model', models)
    .whereNotNull('finished_at')
    .preload('results')
    .orderBy('id')
}

/** In words, because a spreadsheet takes a cell that begins with a minus for a formula. */
function shiftWords(shift: number | null) {
  const text = points(shift)
  if (shift === null || Number(text) === 0) return text
  return `${text} ${shift > 0 ? 'higher' : 'lower'}`
}

function checksCsv(checks: ScoreCheck[]) {
  return toCsv(
    [
      'check',
      'finished_on',
      'model',
      'instructions',
      'names_taken_out',
      'invented_interviews',
      'what_was_changed',
      'cases_with_a_score',
      'average_shift_in_points',
      'result',
    ],
    checks.flatMap((check, index) =>
      checkReport(check.results).variants.map((variant) => [
        index + 1,
        dayText(check.finishedAt!.toJSDate()),
        check.model,
        check.instructions ?? NOT_RECORDED,
        check.redacted ? 'yes, as for real interviews' : 'no',
        check.transcripts,
        SCORE_VARIANTS[variant.variant],
        variant.scored,
        shiftWords(variant.shift),
        describeVariant(variant).text,
      ])
    )
  )
}
