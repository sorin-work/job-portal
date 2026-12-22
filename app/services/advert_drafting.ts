import vine from '@vinejs/vine'
import { DRAFT_LIMITS, tidyDraft, type AdvertDraft } from '#domain/advert_draft'
import { tidyRemarks, type CheckedAdvert } from '#domain/advert_check'
import { EMPLOYMENT_TYPES, REMOTE_POLICIES, SENIORITIES, keysOf } from '#domain/job_options'
import { untrusted } from '#domain/llm'
import { LlmBadAnswer, completeJson, type LlmContext } from '#services/llm/index'

const choices = (record: Record<string, string>) =>
  keysOf(record)
    .map((key) => `"${key}"`)
    .join(' | ')

const DRAFT_INSTRUCTIONS = `You write job adverts for a job board from an employer's notes.

Rules:
- Write in the language of the notes. Plain, friendly and specific, 150 to 350 words.
- Use only facts from the notes. Never invent or guess a fact, however likely it is: no salary, benefits, place, team size, product, history or technology that the notes do not mention.
- Where a reader would expect a fact that is missing, write a short lower-case English name for it in square brackets, for example [salary range], [location], [benefits], [start date] or [team size]. The employer fills these in. Use square brackets for nothing else.
- The company is named in the message. Say nothing else about it unless the notes do.
- Keep the requirements to what the work needs. Do not ask for age, gender, origin, family, health or "native" speakers.
- The description is Markdown: "##" headings and lists, no title at the top, no HTML, no images.

JSON fields:
{
  "title": string, at most ${DRAFT_LIMITS.title.max} characters,
  "description": string with line breaks written as \\n,
  "tags": string[], at most ${DRAFT_LIMITS.tags} skills or tools from the notes,
  "seniority": ${choices(SENIORITIES)},
  "location": string or null, city and country only if the notes name them,
  "remotePolicy": ${choices(REMOTE_POLICIES)} or null if the notes do not say,
  "employmentType": ${choices(EMPLOYMENT_TYPES)} or null if the notes do not say,
  "salary": {"min": number, "max": number} as in the notes, or null if they state none,
  "questions": at most ${DRAFT_LIMITS.questions} short questions for applicants about the work, as {"prompt": string, "kind": "text" | "yes_no", "required": boolean}
}`

const CHECK_INSTRUCTIONS = `You review a job advert before it is published and give the employer advice.

Look only for:
- "unclear": a requirement or task that a reader cannot judge or that can mean several things.
- "wish_list": a long list of must-haves, or must-haves that the work does not need.
- "wording": wording that may put groups of people off or shuts them out, such as by age, gender, origin, family or health.

Rules:
- Every remark is about one sentence or list item. Copy that sentence word for word into "quote".
- Say in "comment" what is wrong and for whom, in one or two sentences. Put a better wording into "suggestion", or null.
- Do not invent facts in a suggestion. Placeholders in square brackets are gaps the employer still fills in; do not remark on them.
- At most 8 remarks, the most important first. An advert without problems gets an empty list.
- Write in the language of the advert.

JSON fields:
{"remarks": [{"quote": string, "kind": "unclear" | "wish_list" | "wording", "comment": string, "suggestion": string or null}]}`

/** Only what a draft cannot do without; tidyDraft() deals with the rest. */
const draftAnswer = vine.compile(
  vine
    .object({
      description: vine.string().trim().minLength(DRAFT_LIMITS.description.min),
    })
    .allowUnknownProperties()
)

const checkAnswer = vine.compile(vine.object({ remarks: vine.array(vine.any().nullable()) }))

/**
 * A draft from an employer's notes. Nothing is saved. Throws an LlmError,
 * and can take minutes.
 */
export async function draftAdvert(
  notes: string,
  companyName: string,
  context: LlmContext = {}
): Promise<AdvertDraft> {
  const { data } = await completeJson(
    {
      purpose: 'drafting',
      system: DRAFT_INSTRUCTIONS,
      messages: [
        {
          role: 'user',
          content: `${untrusted('company', companyName)}\n${untrusted('notes', notes)}`,
        },
      ],
      validator: draftAnswer,
      maxTokens: 3000,
    },
    context
  )
  const draft = tidyDraft(data, notes)
  if (!draft) throw new LlmBadAnswer()
  return draft
}

/** Advice on an advert, each remark about a sentence that is in it. */
export async function checkAdvert(advert: CheckedAdvert, context: LlmContext = {}) {
  const questions = advert.questions.map((question) => `- ${question}`).join('\n')
  const { data } = await completeJson(
    {
      purpose: 'drafting',
      system: CHECK_INSTRUCTIONS,
      messages: [
        {
          role: 'user',
          content: [
            untrusted('title', advert.title),
            untrusted('description', advert.description),
            questions && untrusted('screening questions', questions),
          ].join('\n'),
        },
      ],
      validator: checkAnswer,
      maxTokens: 2500,
    },
    context
  )
  return tidyRemarks(data.remarks, advert)
}
