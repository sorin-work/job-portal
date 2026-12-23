import type { LlmPurpose } from '#domain/llm'
import { interviewQuestions } from '#services/auditor/questions'
import { rejectionDrafts } from '#services/auditor/rejection_drafts'
import { interviewScores } from '#services/auditor/scores'
import type { ModelUse } from '#services/auditor/types'
import { targetFor } from '#services/llm/index'
import { spaceInUse } from '#services/meaning/spaces'

/**
 * Everything models do on this site for a company. The page about it, the
 * public page and the file for an auditor are made from this list and from the
 * settings, and so is the count of what went with a deleted account.
 *
 * Whoever adds a purpose to LLM_PURPOSES adds an entry here, or a reason to
 * NO_USE; a test fails otherwise.
 */
export const MODEL_USES: ModelUse[] = [
  interviewQuestions,
  {
    key: 'transcription',
    purpose: 'transcription',
    title: 'Writing down spoken answers',
    explains: {
      does: 'In an interview for an advert, applicants may speak an answer instead of typing it. An AI model writes it down.',
      gets: 'The recording of that answer.',
      notGets: 'The name, the profile, the question and anything else about the applicant.',
      suggests:
        'The words. It says nothing about the voice, the accent or how somebody spoke, and nobody asks it to.',
      decides: 'The applicant corrects the text before sending it. Only what they send counts.',
      told: 'On the page before the interview begins, and next to the button for recording.',
      object: 'By typing. Nobody has to speak.',
    },
    record: {
      none: 'It suggests nothing about an applicant, and the company is not told which answers were spoken.',
    },
  },
  {
    key: 'speech',
    purpose: 'speech',
    title: 'Reading questions aloud',
    explains: {
      does: 'Applicants can have a question of an interview read aloud.',
      gets: 'The text of the question.',
      notGets: 'Anything about the applicant, and no answer.',
      suggests: 'Nothing. It returns sound.',
      decides: 'There is nothing to decide.',
      told: 'On the page of the interview.',
      object: 'By reading the question instead.',
    },
    record: { none: 'It says nothing about an applicant.' },
  },
  interviewScores,
  rejectionDrafts,
  {
    key: 'meaning',
    purpose: 'embedding',
    // A model is chosen first and used once the vectors are there.
    inUse: async () => (await spaceInUse()) !== null,
    title: 'Finding people whose work is described in other words',
    explains: {
      does: 'An AI model turns texts into rows of numbers, so that similar texts can be found. When the company searches the talent pool or opens the shortlist of an advert, people who say the same in other words are listed too. The list of applicants does not use it.',
      gets: 'The adverts and the words of a search. Of people only if they agreed: their headline, their skills, and the titles and descriptions of their jobs.',
      notGets:
        'Names, contact details, employers, places, dates, education and the text about themselves. Lines about age, nationality, gender or family are taken out as far as the program recognises them.',
      suggests:
        'Who else could fit. They stand after everybody who fits by skills or words and are marked "Found by meaning", so nobody loses a place to them.',
      decides: 'People of the company open a profile and ask to talk. Nothing happens by itself.',
      told: 'Where they are asked for their agreement, on "Jobs for you" and "What companies see". It is off until they say yes.',
      object: 'By switching it off there. The numbers are deleted at once.',
    },
    record: {
      none: 'The lists are worked out when somebody opens them and are not stored, so nobody can say afterwards who was on one.',
    },
  },
  {
    key: 'matching',
    purpose: null,
    title: 'Comparing applicants with an advert, without a model',
    explains: {
      does: 'A fixed calculation compares an application with what the advert asks for and gives 0 to 100 points, always with the reasons. No AI model is part of it, and the same application always gets the same points. The company can sort its applicants by it.',
      gets: 'The skills, the years of work and passed skill tests the applicant shows.',
      notGets: 'The name, age, place, education and gaps in the CV. They cost no points.',
      suggests: 'An order of applicants, only when somebody of the company chooses to sort by it.',
      decides:
        'People of the company. The points move, reject and hide nobody, and those without points are listed too.',
      told: 'On the privacy page. On an advert, candidates see how their own profile fits.',
      object: 'By asking the company. There is no switch for it on this site.',
    },
    record: {
      none: 'The points are worked out when somebody opens the list and are not stored. Nor is it stored who sorted by them, so nobody can say afterwards who saw which order.',
    },
  },
  {
    key: 'drafting',
    purpose: 'drafting',
    title: 'Drafting and checking adverts',
    explains: {
      does: 'The company can have an AI model draft an advert from notes, and have an advert checked for words that keep people away and for things that are missing.',
      gets: 'The notes or the advert, with its questions to applicants.',
      notGets: 'Anything about an applicant.',
      suggests: 'A text, and remarks about sentences in the advert.',
      decides: 'A person of the company changes the text and publishes the advert.',
      told: 'Only here. An advert does not say whether a model helped with it.',
      object: 'There is nothing about an applicant in it.',
    },
    record: { none: 'It is about adverts and not about a person.' },
  },
]

/** Purposes that are no use of a model by a company, and why. */
export const NO_USE: Partial<Record<LlmPurpose, string>> = {
  default:
    'Only tests whether a model answers. Its model stands in for purposes without their own.',
  practice:
    'Practice interviews belong to the candidate. Nothing said in them is stored, and no company learns that there was one.',
  cv_import:
    'Candidates can have a model read their own CV to fill in their profile, and choose what they take. No company learns that they did.',
}

export type UseInForce = { use: ModelUse; model: string | null; own: boolean }

/**
 * What is switched on for a company right now. A purpose without a model is
 * not there at all; a budget that is used up only makes things wait.
 */
export async function usesInForce(companyId: number): Promise<UseInForce[]> {
  const uses: UseInForce[] = []
  for (const use of MODEL_USES) {
    if (!use.purpose) {
      uses.push({ use, model: null, own: false })
      continue
    }
    const target = await targetFor(use.purpose, { companyId })
    if (!target || (use.inUse && !(await use.inUse()))) continue
    uses.push({ use, model: target.model, own: target.own })
  }
  return uses
}
