import { createHash } from 'node:crypto'
import type { HttpContext } from '@adonisjs/core/http'
import vine, { errors } from '@vinejs/vine'
import type Application from '#models/application'
import type ApplicationNote from '#models/application_note'
import type Company from '#models/company'
import { untrusted } from '#domain/llm'
import { redactor } from '#domain/redaction'
import {
  REJECTION_LIMITS,
  REJECTION_REASONS,
  cleanMessage,
  remarksOnDraft,
  tidyRejectionDraft,
  type DraftRemark,
  type Explanation,
  type RejectionReason,
} from '#domain/rejection'
import { peopleOf } from '#services/company_people'
import { OWN_MODEL_NAME } from '#services/llm/company_connection'
import { completeJson } from '#services/llm/index'
import { explanationValidator } from '#validators/rejection'

const INSTRUCTIONS = `You help a company to tell an applicant why their application is not taken further. You write a draft that a person of the company reads and corrects before anything is sent. The email around it already greets them and says that the answer is no, so do neither.

You get the advert and some internal notes. The applicant must never learn what the notes say beyond what is fair and useful to them.

Rules:
- Write two to four sentences, ${REJECTION_LIMITS.message} characters at most, in the language of the advert. Address the applicant as "you" and speak for the company as "we". Plain, kind and direct. No greeting, no sign-off, no lists, no Markdown.
- Write only about the job and about what the application or the talks showed for that job. Leave out everything about the person, even if the notes mention it: character, manner, looks, voice, language or accent, age, origin, religion, family, health, and whether somebody fits in with the team.
- Every statement about the applicant must be in the notes. Never add, guess or sharpen one, and do not say what they did well unless the notes do. The advert only says what the job needs, not what the applicant can do.
- Use words of your own. Never quote the notes, never mention that there are notes, and do not say who thought what, how anybody rated or scored, or what other applicants are like.
- Promise nothing: no later contact, no other job, no keeping of documents, no invitation to apply again, nothing about what would have led to a yes.
- [name], [email] and [phone] stand for something that was taken out. Never write them.
- If the notes hold nothing that can be said under these rules, answer with an empty text. That is a good answer.

JSON fields:
{"text": string}`

const answer = vine.compile(
  vine.object({ text: vine.string().nullable() }).allowUnknownProperties()
)

export type RejectionDraft = {
  /** Null when the notes hold nothing that can be said. */
  text: string | null
  remarks: DraftRemark[]
}

/** Which model it was, for the activity log. The draft itself is kept nowhere. */
export type DraftedBy = { model: string; own: boolean; instructions: string }

/**
 * A draft for the text of a rejection, from the advert and the notes somebody
 * ticked. Nothing is saved and nothing is sent: the text goes to the browser
 * of the person who asked, and comes back only if they send it. Throws an
 * LlmError, and can take minutes.
 *
 * The notes come as a list from the caller and nothing else about the
 * application is read here, except names and numbers to take out. So a
 * rating, a score or another note cannot get into the prompt by accident.
 */
export async function draftRejection(
  application: Application,
  notes: ApplicationNote[],
  reason: RejectionReason | null,
  company: Company
): Promise<{ draft: RejectionDraft; by: DraftedBy }> {
  const { job } = application
  // Former colleagues too, as far as they wrote something here.
  await application.load('notes', (q) => q.preload('author'))
  const people = await peopleOf(company.id)
  const team = [
    ...people.map((person) => person.fullName),
    ...application.notes.flatMap((note) => note.author?.fullName ?? []),
  ]
  const phones = application.candidatePhone ? [application.candidatePhone] : []
  const inNotes = redactor({ names: [application.candidateName, ...team], phones })
  // Not the applicant's name: a Mr Baker may well apply to be a baker.
  const inAdvert = redactor({ names: team, phones: [] })
  const texts = notes.map((note) => inNotes(note.body).text)
  const description = inAdvert(job.description).text

  const { data, model, connectionName, instructions } = await completeJson(
    {
      purpose: 'rejection',
      system: INSTRUCTIONS,
      messages: [
        {
          role: 'user',
          content: [
            untrusted('advert title', job.title),
            untrusted('advert', description),
            ...texts.map((text) => untrusted('note', text)),
            reason &&
              `The company also gives this reason, so do not repeat it: ${REJECTION_REASONS[reason]}`,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ],
      validator: answer,
      maxTokens: 800,
    },
    { companyId: company.id }
  )
  const by = { model, own: connectionName === OWN_MODEL_NAME, instructions }
  const text = tidyRejectionDraft(data.text ?? '')
  if (!text) return { draft: { text: null, remarks: [] }, by }
  const remarks = remarksOnDraft(text, {
    notes: texts,
    advert: `${job.title}\n${description}`,
    known: [company.name, reason ? REJECTION_REASONS[reason] : ''].join('\n'),
  })
  return { draft: { text, remarks }, by }
}

const DRAFTS = 'rejection_drafts'

/** Recognises a draft that comes back as it was. */
function markOf(text: string) {
  const plain = cleanMessage(text).replace(/\s+/g, ' ')
  return createHash('sha256').update(plain).digest('base64url').slice(0, 16)
}

/** Keeps a mark of a draft, not the draft, in the session of the person who asked. */
export function rememberDraft(session: HttpContext['session'], text: string) {
  const marks: string[] = session.get(DRAFTS, [])
  session.put(DRAFTS, [...marks.slice(-9), markOf(text)])
}

/**
 * What the form says with a rejection. A text that is still the draft of a
 * model, to the letter, needs the tick that somebody has read it. The form
 * asks for that as well, but this does not depend on the form.
 */
export async function readExplanation({ request, session }: HttpContext): Promise<Explanation> {
  const { reason, message, confirmed } = await request.validateUsing(explanationValidator)
  const marks: string[] = session.get(DRAFTS, [])
  const isDraft = !!message && marks.includes(markOf(message))
  if (isDraft && !confirmed) {
    throw new errors.E_VALIDATION_ERROR([
      {
        field: 'confirmed',
        rule: 'confirmed',
        message: 'This is the draft as the AI model wrote it. Change it, or tick that you read it.',
      },
    ])
  }
  return { reason: reason ?? null, message: message ?? null, isDraft }
}
