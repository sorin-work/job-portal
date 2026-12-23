import { auditedInterviews, groupBy, isOwn } from '#services/auditor/interviews'
import { recordFile, type ModelUse } from '#services/auditor/types'

type QuestionRow = {
  interview_id: number
  topic: number
  follow_up: boolean
  created_at: Date
  connection_name: string | null
  model: string | null
  instructions: string | null
}

/** The questions of written interviews. The answers and the questions themselves stay out. */
export const interviewQuestions: ModelUse = {
  key: 'questions',
  purpose: 'interview',
  title: 'Asking the questions of a written interview',
  explains: {
    does: 'The company can invite an applicant to an interview in writing. An AI model writes the questions, one after the other, and follows up when an answer is vague. It also writes them in a general interview, which people take once about their field and show to the companies they pick.',
    gets: 'The advert (or the name of the field), the topics the company chose, and what was asked and answered so far.',
    notGets:
      'The name, contact details, CV and profile of the applicant, unless they write something of it into an answer. It is not told what the company hopes to read.',
    suggests:
      'The next question. How many there are and when the interview ends is up to fixed rules.',
    decides:
      'People of the company read the answers and decide about the application. The model decides nothing.',
    told: 'On the page before the interview begins. It starts only when the applicant agrees there.',
    object:
      'With "I would rather talk to a person", on that page and at any time during the interview. It does not count against anybody. The company answers them.',
  },
  exceptOwn:
    'General interviews, and interviews of people who agreed before the page mentioned models of companies, go to the model of this site.',
  record: recordFile({
    name: 'interview-questions.csv',
    counts: 'questions',
    about:
      'One row for each question a model asked in an interview that is over. What was asked and answered is not in it.',
    columns: {
      interview: 'For the advert, or a general interview the applicant attached.',
      topic: 'The number of the topic in the interview, from 1.',
      question: '"opens the topic" or "follows up on an answer".',
      model_recorded:
        '"for this question", or "for the last question of the interview" on older interviews: those kept only the model that asked last.',
    },
    async rows(applicationIds, { trx }) {
      const interviews = await auditedInterviews(applicationIds, trx)
      const questions: QuestionRow[] = await trx
        .from('interview_messages')
        .whereIn('interview_id', [...new Set(interviews.map(({ id }) => id))])
        .whereNot('role', 'candidate')
        .orderBy('interview_id')
        .orderBy('position')
        .select('interview_id', 'topic', 'follow_up', 'created_at')
        .select('connection_name', 'model', 'instructions')
      const byInterview = groupBy(questions, (row) => row.interview_id)

      return interviews.flatMap((interview) =>
        (byInterview.get(interview.id) ?? []).map((row) => {
          const known = row.model ? row : null
          return {
            applicationId: interview.applicationId,
            at: row.created_at,
            by: {
              model: known ? known.model : interview.model,
              own: isOwn(known ? known.connection_name : interview.connectionName),
              instructions: row.instructions,
            },
            cells: {
              interview: interview.kind,
              topic: row.topic + 1,
              question: row.follow_up ? 'follows up on an answer' : 'opens the topic',
              model_recorded: known
                ? 'for this question'
                : 'for the last question of the interview',
            },
          }
        })
      )
    },
  }),
}
