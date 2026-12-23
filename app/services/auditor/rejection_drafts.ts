import { NOT_RECORDED } from '#domain/auditor_file'
import { groupBy } from '#services/auditor/interviews'
import { recordFile, type ModelUse } from '#services/auditor/types'

type Draft = {
  subject_id: number
  actor_id: number | null
  created_at: Date
  meta: {
    answered?: boolean
    notes?: number
    draft?: boolean
    model?: string
    own?: boolean
    instructions?: string
  }
}

type Rejection = {
  application_id: number
  created_at: Date
  has_text: boolean | null
  is_draft: boolean | null
}

/**
 * Drafts of what to tell a rejected applicant. The app keeps no draft, so what is
 * known of one is the entry in the activity log and whether the text that was
 * sent is the same.
 */
export const rejectionDrafts: ModelUse = {
  key: 'rejection_drafts',
  purpose: 'rejection',
  title: 'Drafting what to tell a rejected applicant',
  explains: {
    does: 'Somebody of the company who is about to turn an applicant down can have an AI model draft the text that explains it.',
    gets: 'The advert, the internal notes about the applicant that this person ticks, and the reason if one is chosen.',
    notGets:
      'The CV, the application, scores, ratings and other notes. The name, email address and phone number of the applicant and the names of the team are taken out as far as the program recognises them.',
    suggests: 'A text of a few sentences, or that the notes hold nothing that can be said.',
    decides:
      'A person decides about the rejection. A draft that nobody changed is sent only after they tick that they read it.',
    told: 'On the privacy page. The email with the text does not say whether a model helped with it.',
    object: 'By asking the company. There is no switch for it on this site.',
  },
  record: recordFile({
    name: 'rejection-drafts.csv',
    counts: 'drafts',
    about:
      'One row for each time a model was asked for a draft and answered. Neither the notes nor the text are in it, and the app does not keep the draft.',
    columns: {
      answer: '"a draft", or "nothing that can be said".',
      notes_given: 'How many notes the model got.',
      asked_by: 'Who asked for it.',
      text_sent:
        'What the applicant was told with the next rejection after it: "the draft, word for word", "another text" (which can be a changed draft), "no text", or "nothing yet".',
    },
    async rows(applicationIds, { trx, personOf }) {
      const drafts: Draft[] = await trx
        .from('audit_logs')
        .where('action', 'application.rejection_ai')
        .where('subject_type', 'application')
        .whereIn('subject_id', applicationIds)
        .orderBy('id')
        .select('subject_id', 'actor_id', 'created_at', 'meta')
      // From the steps, because a rejection without a word has no other row.
      const rejections: Rejection[] = await trx
        .from('application_status_changes as steps')
        .leftJoin('application_rejections as said', 'said.status_change_id', 'steps.id')
        .where('steps.to_status', 'rejected')
        .whereIn('steps.application_id', applicationIds)
        .orderBy('steps.id')
        .select('steps.application_id', 'steps.created_at', 'said.is_draft')
        .select(trx.raw('said.message is not null as has_text'))
      const rejectionsOf = groupBy(rejections, (row) => row.application_id)

      return drafts
        .filter(({ meta }) => meta.answered)
        .map(({ subject_id: applicationId, actor_id: actorId, created_at: at, meta }) => {
          const sent = rejectionsOf.get(applicationId)?.find((row) => row.created_at > at)
          return {
            applicationId,
            at,
            by: {
              model: meta.model ?? null,
              own: meta.own ?? null,
              instructions: meta.instructions ?? null,
            },
            changed: sent?.is_draft === false,
            cells: {
              answer:
                meta.draft === undefined
                  ? NOT_RECORDED
                  : meta.draft
                    ? 'a draft'
                    : 'nothing that can be said',
              notes_given: meta.notes ?? null,
              asked_by: personOf(actorId),
              text_sent: sent ? textSent(sent) : 'nothing yet',
            },
          }
        })
    },
  }),
}

function textSent({ has_text: hasText, is_draft: isDraft }: Rejection) {
  if (!hasText) return 'no text'
  if (isDraft === null) return `a text, and whether it was the draft is ${NOT_RECORDED}`
  return isDraft ? 'the draft, word for word' : 'another text'
}
