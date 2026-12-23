import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Application from '#models/application'
import InterviewForm from '#models/interview_form'
import InterviewFormCorrection from '#models/interview_form_correction'
import InterviewKit from '#models/interview_kit'
import type User from '#models/user'
import {
  CORRECTIONS_MAX,
  FORM_BLOCKS,
  LEVEL_KEYS,
  RECOMMENDATION_KEYS,
  beginBlock,
  emptyContent,
  mayRead,
  mayReplace,
  sendProblem,
  valueNow,
  type FormBlock,
  type FormContent,
  type FormSeat,
} from '#domain/interview_kit'
import { isActive } from '#domain/pipeline'
import { peopleOf } from '#services/company_people'

/**
 * The forms people fill in about their conversations with an applicant.
 *
 * What a form says leaves this file in two ways only: `ownForm` gives it to
 * its author, and `readForms` to those who may read all of them. Everything
 * else in the app gets `sentCount` at most. Beginning, sending and choosing
 * to read happen under the lock of the application, so that nobody does two
 * of them at once. None of it moves the application.
 */

/** Something that cannot be done now; the message is for the person who tried. */
export class FormRefused extends Error {}

/** Another page has saved the same draft since. `stored` is what it says now. */
export class DraftChanged extends FormRefused {
  constructor(readonly stored: InterviewForm) {
    super('This form was changed on another page since you opened it here.')
  }
}

const GONE = 'This form is not here any more.'
const SENT = 'You have sent this form already.'

/* ---------------------------------------------------------------- the kit */

/** For a copy of an advert, which starts with the same kit. */
export async function copyKit(fromJobId: number, toJobId: number, trx: TransactionClientContract) {
  const kit = await InterviewKit.query({ client: trx }).where('job_id', fromJobId).first()
  if (kit) await InterviewKit.create({ jobId: toJobId, topics: kit.topics }, { client: trx })
}

/* ---------------------------------------------------------------- reading */

/** The viewer's own form about an applicant, a draft or sent. */
export async function ownForm(
  applicationId: number,
  userId: number,
  trx?: TransactionClientContract
): Promise<InterviewForm | null> {
  return InterviewForm.query(trx ? { client: trx } : undefined)
    .where('application_id', applicationId)
    .where('author_id', userId)
    .preload('corrections')
    .first()
}

export async function seatOfViewer(
  applicationId: number,
  userId: number,
  trx?: TransactionClientContract
): Promise<FormSeat> {
  const form = await ownForm(applicationId, userId, trx)
  const reader = await (trx ?? db)
    .from('interview_form_readers')
    .where({ application_id: applicationId, user_id: userId })
    .first()
  return { own: !form ? 'none' : form.sentAt ? 'sent' : 'draft', reads: !!reader }
}

/** All that somebody learns about the forms of others before sending their own. */
export async function sentCount(
  applicationId: number,
  trx?: TransactionClientContract
): Promise<number> {
  const row = await (trx ?? db)
    .from('interview_forms')
    .where('application_id', applicationId)
    .whereNotNull('sent_at')
    .count('* as total')
    .first()
  return Number(row?.total ?? 0)
}

/** Every sent form, or null for somebody who may not read them yet. */
export async function readForms(applicationId: number, viewer: User) {
  if (!mayRead(await seatOfViewer(applicationId, viewer.id))) return null
  return InterviewForm.query()
    .where('application_id', applicationId)
    .whereNotNull('sent_at')
    .preload('author')
    .preload('corrections')
    .orderBy('id', 'asc')
}

/** Who reads the forms without having written one. */
export async function readersOf(applicationId: number): Promise<string[]> {
  const rows = await db
    .from('interview_form_readers as r')
    .join('users as u', 'u.id', 'r.user_id')
    .where('r.application_id', applicationId)
    .orderBy('r.id')
    .select('u.full_name')
  return rows.map((row) => row.full_name as string)
}

export async function blockFor(
  application: Application,
  seat: FormSeat,
  trx?: TransactionClientContract
): Promise<FormBlock | null> {
  const kit = await InterviewKit.query(trx ? { client: trx } : undefined)
    .where('job_id', application.jobId)
    .first()
  return beginBlock({
    erased: application.anonymisedAt !== null,
    reads: seat.reads,
    active: isActive(application.status),
    hasKit: kit !== null,
  })
}

/* ---------------------------------------------------------------- writing */

async function locked<Result>(
  applicationId: number,
  work: (application: Application, trx: TransactionClientContract) => Promise<Result>
): Promise<Result> {
  return db.transaction(async (trx) => {
    const application = await Application.query({ client: trx })
      .where('id', applicationId)
      .forUpdate()
      .first()
    if (!application || application.anonymisedAt) throw new FormRefused(FORM_BLOCKS.erased)
    return work(application, trx)
  })
}

/** Begins a form with a copy of the kit. A second click finds the first one's. */
export async function beginForm(applicationId: number, author: User): Promise<InterviewForm> {
  return locked(applicationId, async (application, trx) => {
    const existing = await ownForm(applicationId, author.id, trx)
    if (existing) return existing
    const block = await blockFor(
      application,
      await seatOfViewer(applicationId, author.id, trx),
      trx
    )
    if (block) throw new FormRefused(FORM_BLOCKS[block])
    const kit = await InterviewKit.query({ client: trx })
      .where('job_id', application.jobId)
      .firstOrFail()
    return InterviewForm.create(
      {
        applicationId,
        authorId: author.id,
        topics: kit.topics,
        content: emptyContent(kit.topics.length),
        version: 0,
      },
      { client: trx }
    )
  })
}

export type DraftSave = { base: number; version: number; tab: string; content: FormContent }

/** Puts what a page sent into the draft, or throws. The row has to be locked. */
function replace(form: InterviewForm | null, save: DraftSave): InterviewForm {
  if (!form) throw new FormRefused(GONE)
  if (form.sentAt) throw new FormRefused(SENT)
  if (!mayReplace(form, save)) throw new DraftChanged(form)
  if (save.content.answers.length !== form.topics.length) {
    throw new FormRefused('This does not fit the topics of your form. Please load the page again.')
  }
  return form.merge({ content: save.content, version: save.version, savedFrom: save.tab })
}

const lockForm = (applicationId: number, userId: number, trx: TransactionClientContract) =>
  InterviewForm.query({ client: trx })
    .where('application_id', applicationId)
    .where('author_id', userId)
    .forUpdate()
    .first()

/**
 * Saves a draft. The application is not locked: this happens every few
 * seconds, and a row that was deleted meanwhile is not found.
 */
export async function saveDraft(applicationId: number, author: User, save: DraftSave) {
  await db.transaction(async (trx) => {
    await replace(await lockForm(applicationId, author.id, trx), save).save()
  })
}

/**
 * Sends a form with what is on the page, for good. False when it had been
 * sent before, by a click whose answer got lost.
 */
export async function sendForm(
  applicationId: number,
  author: User,
  save: DraftSave
): Promise<boolean> {
  return locked(applicationId, async (_, trx) => {
    const form = await lockForm(applicationId, author.id, trx)
    if (form?.sentAt) return false
    replace(form, save)
    const problem = sendProblem(form!.topics, save.content)
    if (problem) throw new FormRefused(problem)
    await form!.merge({ sentAt: DateTime.now(), savedFrom: null }).save()
    return true
  })
}

/** Deletes the author's own draft. A sent form stays. */
export async function dropDraft(applicationId: number, author: User): Promise<void> {
  await locked(applicationId, async (_, trx) => {
    const form = await lockForm(applicationId, author.id, trx)
    if (form?.sentAt) throw new FormRefused(SENT)
    await form?.delete()
  })
}

/**
 * Says something differently after sending. By now the author could read the
 * others, so the form stays as it was sent and this stands next to it with
 * its date.
 */
export async function correctForm(
  applicationId: number,
  author: User,
  correction: { topic: number | null; value: string; reason: string }
): Promise<void> {
  const { topic, value, reason } = correction
  await locked(applicationId, async (_, trx) => {
    const form = await lockForm(applicationId, author.id, trx)
    if (!form?.sentAt) throw new FormRefused('Only a form that was sent can be corrected.')
    const known: readonly string[] = topic === null ? RECOMMENDATION_KEYS : LEVEL_KEYS
    if ((topic !== null && !form.topics[topic]) || !known.includes(value)) {
      throw new FormRefused('Choose what you correct and what it should say.')
    }
    await form.load('corrections')
    if (form.corrections.length >= CORRECTIONS_MAX) {
      throw new FormRefused(`A form can be corrected ${CORRECTIONS_MAX} times.`)
    }
    const sent = topic === null ? form.content.recommendation! : form.content.answers[topic].level!
    if (
      valueNow(
        sent,
        form.corrections.filter((row) => row.topic === topic)
      ) === value
    ) {
      throw new FormRefused('Your form says that already.')
    }
    await InterviewFormCorrection.create({ formId: form.id, topic, value, reason }, { client: trx })
  })
}

/* ---------------------------------------------- reading without a form */

/**
 * For somebody who takes no part in the interviews. They can read from now
 * on and never write a form about this applicant. A draft of theirs goes.
 */
export async function readWithoutForm(applicationId: number, user: User): Promise<void> {
  await locked(applicationId, async (_, trx) => {
    const form = await lockForm(applicationId, user.id, trx)
    if (form?.sentAt) throw new FormRefused('You have sent your form, so you can read the others.')
    await form?.delete()
    const reader = { application_id: applicationId, user_id: user.id }
    // A second click: the lock has made it wait for the first.
    if (await trx.from('interview_form_readers').where(reader).first()) return
    await trx.table('interview_form_readers').insert({ ...reader, created_at: new Date() })
  })
}

/** Takes the choice back, as long as there was nothing to read. */
export async function writeAfterAll(applicationId: number, user: User): Promise<void> {
  await locked(applicationId, async (_, trx) => {
    if (await sentCount(applicationId, trx)) {
      throw new FormRefused(
        'There are forms that you could read, so you cannot write one any more.'
      )
    }
    await trx
      .from('interview_form_readers')
      .where({ application_id: applicationId, user_id: user.id })
      .delete()
  })
}

/* --------------------------------------------------------------- deleting */

/**
 * Everything written about these applicants, for deleting an account. The
 * caller holds the locks of the applications.
 */
export async function removeInterviewForms(
  applicationIds: number[],
  trx: TransactionClientContract
) {
  await trx.from('interview_forms').whereIn('application_id', applicationIds).delete()
  await trx.from('interview_form_readers').whereIn('application_id', applicationIds).delete()
}

/** The unfinished forms of a colleague who deletes their account. Sent ones stay. */
export async function dropDraftsOf(userId: number, trx: TransactionClientContract) {
  await trx.from('interview_forms').where('author_id', userId).whereNull('sent_at').delete()
}

/**
 * Deletes the unfinished forms of people who no longer work for the company:
 * nobody else can see them or finish them. The scheduler calls this for all
 * companies, because being an admin ends without a word to anyone.
 */
export async function dropDraftsOfAbsent(companyId?: number): Promise<number> {
  const drafts = await db
    .from('interview_forms as f')
    .join('applications as a', 'a.id', 'f.application_id')
    .join('jobs as j', 'j.id', 'a.job_id')
    .whereNull('f.sent_at')
    .if(companyId !== undefined, (query) => query.where('j.company_id', companyId!))
    .select('f.id', 'f.author_id', 'j.company_id')
  const working = new Map<number, Set<number>>()
  const left: number[] = []
  for (const draft of drafts) {
    if (!working.has(draft.company_id)) {
      const people = await peopleOf(draft.company_id)
      working.set(draft.company_id, new Set(people.map((person) => person.id)))
    }
    if (!working.get(draft.company_id)!.has(draft.author_id)) left.push(draft.id)
  }
  if (!left.length) return 0
  await db.from('interview_forms').whereIn('id', left).whereNull('sent_at').delete()
  return left.length
}
