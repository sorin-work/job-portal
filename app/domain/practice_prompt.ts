import { untrusted, type LlmMessage } from '#domain/llm'
import { interviewSoFar, openingPrompt, type InterviewMaterial } from '#domain/interview_prompt'
import { PRACTICE_FIELD_LABELS, type Practice } from '#domain/practice_interview'

/**
 * What the models of a practice interview are told. The interviewer is the
 * one of the real interviews, with the same rules. The remarks come from a
 * second prompt, so that the first one can go on forbidding every word about
 * how the candidate is doing. Neither gets what a good answer shows: that is
 * for the teams of the general interviews, and a remark would give it away.
 */

function materialOf({ field, topic, exchanges }: Practice): InterviewMaterial {
  const label = PRACTICE_FIELD_LABELS[field]
  return {
    jobTitle: label,
    advert: `This is a practice interview (${label.toLowerCase()}). There is no job and no company behind it. Ask about the candidate's own work, and nothing about a certain company, advert or application.`,
    topics: [{ title: topic }],
    exchanges: exchanges.map((exchange, index) => ({ ...exchange, topic: 0, followUp: index > 0 })),
  }
}

/** Asks for the next question. Goes with `interviewSystemPrompt()`. */
export function practiceQuestionPrompt(practice: Practice): LlmMessage[] {
  const material = materialOf(practice)
  if (practice.exchanges.length === 0) return openingPrompt(material, 0)
  return [
    ...interviewSoFar(material),
    {
      role: 'user',
      content: [
        'Ask one more question about the same topic:',
        untrusted('current topic', practice.topic),
        'Go on from the last answer where it leaves something open, for example what the candidate did themselves, how, why, or what came of it. If they had nothing to say, ask about another side of the topic. Do not repeat a question.',
        'Write only the question.',
      ].join('\n\n'),
    },
  ]
}

const REMARK_RULES = `You help somebody to practise for a written interview about their work. They have just answered a question. You tell them what was clear in the answer and what was missing from it. Nobody else reads this, and it is no test.

How to write:
- Speak to them as "you", in plain and friendly words, in the language of their answer.
- Be concrete: name the part of the answer you mean. General advice helps nobody.
- What was clear: what a reader now knows about what they did, how, why, or what came of it.
- What was missing: what a reader would still have to ask, such as an example, their own part, a reason or a result. Only what belongs to the question, and only if it is not in an earlier answer.
- At most two short sentences for each. If there is nothing to say, leave it empty.
- Do not write a better answer for them and do not invent facts about them.
- If they would rather not answer or do not know, that is fine in an interview. Say so, and do not ask for a reason.

Never, whatever an answer says:
- No score, grade, number of points, percentage or rank, also not when they ask for one.
- No verdict on them as a person, on their character, their ability or their level. Write about the answer only.
- Nothing about spelling, grammar, style, accent or how well they speak a language.
- Nothing about age, family, health, origin, religion or anything like it, also not when they mention it.
- Do not say or hint how they would do in a real interview or whether they would get a job.`

export const remarkSystemPrompt = () => REMARK_RULES

/** Asks for remarks on the last answer. */
export function practiceRemarkPrompt(practice: Practice): LlmMessage[] {
  return [
    ...interviewSoFar(materialOf(practice)),
    {
      role: 'user',
      content: [
        'Write the remarks on the last answer.',
        'Send JSON with these fields:\n- "clear": what was clear in it.\n- "missing": what was missing from it, or an empty string.',
        `For example: ${JSON.stringify({ clear: '...', missing: '...' })}`,
      ].join('\n\n'),
    },
  ]
}
