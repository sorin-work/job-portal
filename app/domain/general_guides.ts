import type { GeneralField } from './general_interview.js'
import type { InterviewGuideCopy } from './interview.js'

/**
 * What an admin starts from. Nobody can take one of these before it has been
 * saved. In a file of its own because no page may import it: what a good
 * answer shows would then be in the script every candidate downloads.
 */
export const DEFAULT_GENERAL_GUIDES: Record<GeneralField, InterviewGuideCopy> = {
  backend: {
    introduction: null,
    topics: [
      {
        title: 'A service or an API you built or ran',
        lookFor: 'What it did, how much it was used, and what their own part in it was.',
      },
      {
        title: 'Working with a database: a data model or a slow query',
        lookFor: 'A concrete case, how they found the cause, and what they traded for what.',
      },
      {
        title: 'Something that broke in production',
        lookFor: 'How they noticed and narrowed it down, and what they changed afterwards.',
      },
      {
        title: 'Testing and reviewing code',
        lookFor: 'What they test and what not, with a reason. How they give and take remarks.',
      },
    ],
    minutes: 40,
    maxQuestions: 12,
  },
  data: {
    introduction: null,
    topics: [
      {
        title: 'A question you answered with data',
        lookFor: 'Who needed the answer, how they got there, and what was decided because of it.',
      },
      {
        title: 'Data that was wrong or missing',
        lookFor: 'How they noticed, what they did about it, and what they told the others.',
      },
      {
        title: 'A pipeline, a model or a report you kept running',
        lookFor: 'How they know that it still works, and what happens when it does not.',
      },
      {
        title: 'Explaining a result to people who do not work with data',
        lookFor: 'Plain words, and honesty about what the numbers do not say.',
      },
    ],
    minutes: 40,
    maxQuestions: 12,
  },
  design: {
    introduction: null,
    topics: [
      {
        title: 'A design from the first idea to what people used',
        lookFor: 'What the problem was, what their own part was, and what came of it.',
      },
      {
        title: 'Learning from the people who use it',
        lookFor: 'How they asked or watched, and something they changed because of it.',
      },
      {
        title: 'Working with developers',
        lookFor: 'What they hand over, and how they deal with what cannot be built.',
      },
      {
        title: 'A design that everybody can use',
        lookFor: 'Contrast, keyboard, wording or similar, with an example of their own.',
      },
    ],
    minutes: 40,
    maxQuestions: 12,
  },
  support: {
    introduction: null,
    topics: [
      {
        title: 'A difficult conversation with a customer',
        lookFor: 'What the customer needed, what they said, and how it ended.',
      },
      {
        title: 'A problem you could not solve yourself',
        lookFor: 'How they described it to others, and how the customer was kept informed.',
      },
      {
        title: 'Doing many things at once',
        lookFor: 'How they decide what comes first, with an example.',
      },
      {
        title: 'Making the next question unnecessary',
        lookFor: 'Something they wrote, changed or passed on so that it was asked less.',
      },
    ],
    minutes: 30,
    maxQuestions: 10,
  },
}
