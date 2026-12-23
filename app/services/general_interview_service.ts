import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import GeneralInterviewGuide from '#models/general_interview_guide'
import Interview from '#models/interview'
import type User from '#models/user'
import {
  GENERAL_FIELDS,
  isValid,
  retakeFrom,
  shownToTeam,
  type GeneralField,
} from '#domain/general_interview'
import { INVITATION_DAYS, type InterviewGuideCopy } from '#domain/interview'
import { isActive } from '#domain/pipeline'
import { forgetStart } from '#services/general_interview_attempts'
import { isOnHold } from '#services/interview_subject'
import { llmAvailable } from '#services/llm/index'

/**
 * General interviews: the guides of the admins, the attempts of a candidate,
 * and which applications show one. Taking it is the same as for any other
 * interview and in app/services/interview_service.ts.
 *
 * An application is attached to a field, not to an interview. What its team
 * reads is worked out here, in `shownOn`, every time: the latest one that
 * counts, or nothing.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class GeneralInterviewRefused extends Error {}

/** Runs the work with the candidate's row locked, like changes to the profile. */
function asCandidate<Result>(
  userId: number,
  work: (trx: TransactionClientContract) => Promise<Result>
) {
  return db.transaction(async (trx) => {
    await lockCandidate(userId, trx)
    return work(trx)
  })
}

async function lockCandidate(userId: number, trx: TransactionClientContract) {
  await trx.from('users').where('id', userId).forUpdate().select('id')
}

/* ------------------------------------------------------------ the guides */

/**
 * Saves what an admin wrote as the next version. Switching the same content
 * on or off is not a new one. `base` is the version that was on the page: two
 * admins do not overwrite each other without noticing.
 */
export async function saveGeneralGuide(
  field: GeneralField,
  { enabled, ...copy }: InterviewGuideCopy & { enabled: boolean },
  base: number,
  by: User
) {
  const stale = 'Somebody else has saved this interview since you opened it. Reload the page first.'
  const latest = await GeneralInterviewGuide.current(field)
  if ((latest?.version ?? 0) !== base) throw new GeneralInterviewRefused(stale)
  if (latest && sameGuide(latest.copy(), copy)) {
    return latest.merge({ enabled }).save()
  }
  try {
    return await GeneralInterviewGuide.create({
      field,
      version: base + 1,
      enabled,
      ...copy,
      createdById: by.id,
    })
  } catch (error) {
    if ((error as { code?: string }).code !== '23505') throw error
    throw new GeneralInterviewRefused(stale)
  }
}

/** Field by field: jsonb does not keep the order of the keys. */
function sameGuide(a: InterviewGuideCopy, b: InterviewGuideCopy) {
  const flat = ({ introduction, minutes, maxQuestions, topics }: InterviewGuideCopy) =>
    JSON.stringify([
      introduction,
      minutes,
      maxQuestions,
      ...topics.map((t) => [t.title, t.lookFor]),
    ])
  return flat(a) === flat(b)
}

/** The newest version of each field that has one. */
export async function currentGuides() {
  const rows = await GeneralInterviewGuide.query()
    .distinctOn('field')
    .orderBy('field')
    .orderBy('version', 'desc')
  return new Map(rows.map((row) => [row.field, row]))
}

/** The fields a candidate can start an interview in right now. */
export async function offeredFields(): Promise<GeneralField[]> {
  if (!(await llmAvailable('interview'))) return []
  const guides = await currentGuides()
  return GENERAL_FIELDS.filter((field) => guides.get(field)?.enabled)
}

/* ---------------------------------------------------- what somebody has */

/**
 * The interviews that count, at most one per person and field. The rule is
 * `counts` in app/domain/general_interview.ts, in SQL.
 */
function latestOf(userIds: number[], trx?: TransactionClientContract) {
  return Interview.query({ client: trx })
    .distinctOn('candidate_id', 'field')
    .whereIn('candidate_id', userIds)
    .where('status', 'finished')
    .whereIn('end_reason', ['complete', 'time'])
    .whereHas('messages', (q) => q.where('role', 'candidate'))
    .orderBy('candidate_id')
    .orderBy('field')
    .orderBy('finished_at', 'desc')
}

/** The valid ones, which can be attached. */
export async function validInterviews(userId: number, trx?: TransactionClientContract) {
  const now = new Date()
  const rows = await latestOf([userId], trx)
  return rows.filter((row) => isValid(row.finishedAt!.toJSDate(), now))
}

/** For the talent pool: that there is one, by person, and nothing about it. */
export async function validFieldsOf(userIds: number[], trx?: TransactionClientContract) {
  const now = new Date()
  const fields = new Map<number, GeneralField[]>()
  if (userIds.length === 0) return fields
  for (const row of await latestOf(userIds, trx)) {
    if (!isValid(row.finishedAt!.toJSDate(), now)) continue
    fields.set(row.candidateId!, [...(fields.get(row.candidateId!) ?? []), row.field!])
  }
  return fields
}

/** Everything the candidate has, for their own pages. */
export async function generalInterviewsOf(userId: number) {
  const all = await Interview.query()
    .where('candidate_id', userId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
  const latest = await latestOf([userId])
  const attempts = await db.from('general_interview_attempts').where('user_id', userId)
  const now = new Date()
  return {
    offered: await offeredFields(),
    byField: new Map(
      GENERAL_FIELDS.map((field) => {
        const current = latest.find((row) => row.field === field) ?? null
        const others = all.filter((row) => row.field === field && row.id !== current?.id)
        const started = attempts.find((row) => row.field === field)?.last_started_at as
          Date | undefined
        return [
          field,
          {
            current,
            /** Opened or begun, and not over. */
            open: others.find((row) => ['invited', 'active'].includes(row.status)) ?? null,
            /** Broke off, so it does not count. */
            broken: others.find((row) => row.status === 'finished') ?? null,
            retakeFrom: retakeFrom(started ?? null, now),
          },
        ]
      })
    ),
  }
}

/* ------------------------------------------------- taking and deleting */

/**
 * The page of an interview needs one to be about. It is made when the
 * candidate opens it and starts with their consent, like an invitation. What
 * broke off before is deleted by then.
 */
export async function openGeneralInterview(user: User, field: GeneralField): Promise<Interview> {
  const offered = await offeredFields()
  return asCandidate(user.id, async (trx) => {
    const mine = () =>
      Interview.query({ client: trx }).where('candidate_id', user.id).where('field', field)
    const open = await mine().whereIn('status', ['invited', 'active']).first()
    if (open?.status === 'active') return open
    if (!offered.includes(field)) {
      throw new GeneralInterviewRefused('This interview is not offered at the moment.')
    }

    const attempt = await trx
      .from('general_interview_attempts')
      .where('user_id', user.id)
      .where('field', field)
      .first()
    const from = retakeFrom(attempt?.last_started_at ?? null, new Date())
    if (from) {
      throw new GeneralInterviewRefused(
        `You can take it once a month. The next time is from ${DateTime.fromJSDate(from).toISODate()}.`
      )
    }
    if (open) return open

    const latest = await latestOf([user.id], trx)
    const current = latest.find((row) => row.field === field)
    await mine()
      .if(current, (q) => q.whereNot('id', current!.id))
      .delete()
    return Interview.create(
      {
        candidateId: user.id,
        field,
        status: 'invited',
        // Not looked at before the start: nobody waits for this one.
        expiresAt: DateTime.now().plus({ days: INVITATION_DAYS }),
      },
      { client: trx }
    )
  })
}

/**
 * Stops an attempt and deletes it. The one from before stays what it was. The
 * month counts unless there was no question yet.
 */
export async function stopAttempt(user: User, field: GeneralField) {
  return asCandidate(user.id, async (trx) => {
    const attempt = await Interview.query({ client: trx })
      .where('candidate_id', user.id)
      .where('field', field)
      .whereIn('status', ['invited', 'active'])
      .preload('messages')
      .first()
    if (!attempt) return false
    if (attempt.status === 'active' && attempt.messages.length === 0) {
      await forgetStart(user.id, field, trx)
    }
    await attempt.useTransaction(trx).delete()
    return true
  })
}

/**
 * Deletes everything about a field: the interview, attempts, scores and
 * corrections, and takes it off every application. So one that is taken later
 * is not shown anywhere the candidate has not said so again.
 */
export async function deleteGeneralInterview(user: User, field: GeneralField) {
  await asCandidate(user.id, async (trx) => {
    await Interview.query({ client: trx })
      .where('candidate_id', user.id)
      .where('field', field)
      .delete()
    await trx
      .from('application_general_interviews')
      .where('field', field)
      .whereIn('application_id', (q) =>
        q.from('applications').where('candidate_id', user.id).select('id')
      )
      .delete()
  })
}

/* ------------------------------------------------------------- attaching */

/**
 * Which of these can go with an application. While one is being made: call it
 * before anything else in the transaction, because it locks the candidate.
 */
export async function attachable(
  userId: number,
  chosen: GeneralField[],
  trx?: TransactionClientContract
): Promise<GeneralField[]> {
  if (chosen.length === 0) return []
  if (trx) await lockCandidate(userId, trx)
  const interviews = await validInterviews(userId, trx)
  const valid = interviews.map((row) => row.field)
  return GENERAL_FIELDS.filter((field) => chosen.includes(field) && valid.includes(field))
}

export async function attachTo(
  applicationId: number,
  fields: GeneralField[],
  trx: TransactionClientContract
) {
  for (const field of fields) {
    await trx.rawQuery(
      `INSERT INTO application_general_interviews (application_id, field, created_at)
       VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
      [applicationId, field, new Date()]
    )
  }
}

/** Attaches one to an application that is there already. */
export async function attach(user: User, application: Application, field: GeneralField) {
  await asCandidate(user.id, async (trx) => {
    const now = await Application.query({ client: trx })
      .where('id', application.id)
      .where('candidate_id', user.id)
      .firstOrFail()
    if (!isActive(now.status)) {
      throw new GeneralInterviewRefused('This application is closed, so nothing can be added.')
    }
    const [valid] = await attachable(user.id, [field], trx)
    if (!valid) {
      throw new GeneralInterviewRefused('You have no valid interview in this field to show.')
    }
    await attachTo(application.id, [field], trx)
  })
}

/** Works for a closed application as well: it is the candidate's interview. */
export async function detach(user: User, application: Application, field: GeneralField) {
  await asCandidate(user.id, async (trx) => {
    await trx
      .from('application_general_interviews')
      .where('application_id', application.id)
      .where('field', field)
      .delete()
  })
}

export async function attachedFields(applicationId: number): Promise<GeneralField[]> {
  const rows = await db
    .from('application_general_interviews')
    .where('application_id', applicationId)
    .select('field')
  return rows.map((row) => row.field)
}

/* -------------------------------------------------------- what teams see */

/**
 * The general interviews the team of an application may read. This and
 * shownOnEach are the only way to one from the company's side; whoever calls
 * them has checked the company.
 */
export async function shownOn(application: Application): Promise<Interview[]> {
  const shown = await shownOnEach([application.id])
  const rows = shown.get(application.id) ?? []
  for (const row of rows) await row.load('messages')
  return rows
}

/** The same for many applications at once, by application and without the messages. */
export async function shownOnEach(applicationIds: number[], trx?: TransactionClientContract) {
  const shown = new Map<number, Interview[]>()
  const attached: Array<{ application_id: number; field: GeneralField }> = await (trx ?? db)
    .from('application_general_interviews')
    .whereIn('application_id', applicationIds)
    .select('application_id', 'field')
  if (attached.length === 0) return shown

  const applications = await Application.query({ client: trx })
    .whereIn(
      'id',
      attached.map((row) => row.application_id)
    )
    .whereNotNull('candidate_id')
    .preload('job', (q) => q.preload('company'))
    .preload('history')
  const latest = await latestOf(
    applications.map((application) => application.candidateId!),
    trx
  )
  for (const { id, candidateId, status, job, history } of applications) {
    const last = history.at(-1)
    const facts = {
      status,
      closedAt:
        last && last.toStatus === status && !isActive(last.toStatus)
          ? last.createdAt.toJSDate()
          : null,
      onHold: isOnHold(job),
    }
    const rows = latest.filter(
      (row) =>
        row.candidateId === candidateId &&
        attached.some((one) => one.application_id === id && one.field === row.field) &&
        shownToTeam({ ...facts, finishedAt: row.finishedAt!.toJSDate() })
    )
    shown.set(id, rows)
  }
  return shown
}
