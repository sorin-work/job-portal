import { GAP_WORDS, correctionOf, dayText, scoreWords, wasAsked } from '#domain/auditor_file'
import type { EarlierScores, TopicScore } from '#domain/scorecard'
import { auditedInterviews, groupBy, isOwn } from '#services/auditor/interviews'
import { recordFile, type ModelUse } from '#services/auditor/types'

type Card = {
  id: number
  interview_id: number
  topics: TopicScore[]
  earlier: EarlierScores[]
  scored_at: Date
  connection_name: string | null
  model: string | null
  instructions: string | null
}

type CorrectionRow = {
  scorecard_id: number
  company_id: number
  topic: number
  score: number | null
  corrected_by_id: number | null
  corrected_at: Date
}

/** The scorings of a card in order, each until the next one took its place. */
function scoringsOf(card: Card) {
  const earlier = card.earlier.map((scoring) => ({
    from: new Date(scoring.scoredAt),
    until: new Date(scoring.replacedAt) as Date | null,
    model: scoring.model,
    connectionName: scoring.connectionName,
    instructions: scoring.instructions,
    topics: scoring.topics,
  }))
  return [
    ...earlier,
    {
      from: card.scored_at,
      until: null,
      model: card.model,
      connectionName: card.connection_name,
      instructions: card.instructions,
      topics: card.topics,
    },
  ]
}

/** Suggested scores of written interviews. No title of a topic, reason or quote. */
export const interviewScores: ModelUse = {
  key: 'scores',
  purpose: 'scoring',
  title: 'Suggesting scores for a written interview',
  explains: {
    does: 'After a written interview an AI model may suggest a score from 1 to 5 for each topic, with a reason and quotes from the answers. There is no score for the whole interview and no order of applicants by it.',
    gets: 'One topic at a time: its title, what the company hopes to read, the questions and the answers.',
    notGets:
      'The CV, the profile, the cover letter and the advert. The name, email address and phone number of the applicant are taken out of the answers as far as the program recognises them.',
    suggests:
      'A score for each topic, or "not enough to say". A score without a quote that is really in the answers is dropped.',
    decides:
      'People of the company see each suggestion next to the answers, can change it, and decide about the application. No score moves or rejects anybody.',
    told: 'On the page before the interview begins, which the applicant has to agree to. After the decision, or earlier if the company allows it, they can read in words how each topic was judged.',
    object:
      'By asking to talk to a person instead of the interview. After it, by asking once that a person looks at the scores again; the company is asked to answer within 14 days. A general interview belongs to the applicant, who can take it off the application.',
  },
  exceptOwn:
    'General interviews, and interviews of people who agreed before the page mentioned models of companies, go to the model of this site.',
  record: recordFile({
    name: 'interview-scores.csv',
    counts: 'suggested scores',
    about:
      'One row for each topic of an interview that a model was asked to score. Topics nobody reached or answered have no row, because no model was asked. A general interview stands once for each application it is attached to.',
    columns: {
      interview: 'For the advert, or a general interview the applicant attached.',
      topic: 'The number of the topic in the interview, from 1.',
      suggested:
        '1 to 5, "not enough to say", or "nothing". "not shown" when the applicant asked for a person afterwards: then nobody sees what was suggested, also not here.',
      why_no_score: 'Why there is none.',
      scored_again_on:
        'The day a later scoring took the place of this one, which then has rows of its own. Scorings that were replaced before the app kept them are missing.',
      person_changed_it_to:
        'What a person put in its place, the same number if they confirmed it. Empty: nobody did, which does not say that somebody agreed. Only the last correction is known here; the activity log of the company has every one.',
      changed_on: 'The day of the correction.',
      changed_by: 'Who made it.',
      correction_was_about:
        '"an earlier suggestion" when the interview was scored again after the correction. The correction still counts.',
      score_that_counts:
        'The one the company sees today: that of a person before that of the model.',
      asked_to_look_again_on:
        'The day the applicant asked that a person looks at the interview again.',
      answered_on: 'The day the company answered that.',
      answer_changed_something: 'Whether the company said that a score changed because of it.',
    },
    async rows(applicationIds, { trx, personOf }) {
      const interviews = await auditedInterviews(applicationIds, trx)
      const ids = [...new Set(interviews.map(({ id }) => id))]
      const cards: Card[] = await trx
        .from('interview_scorecards')
        .whereIn('interview_id', ids)
        .whereNotNull('topics')
        .select('id', 'interview_id', 'topics', 'earlier', 'scored_at')
        .select('connection_name', 'model', 'instructions')
      const corrections: CorrectionRow[] = await trx
        .from('interview_score_corrections')
        .whereIn(
          'scorecard_id',
          cards.map(({ id }) => id)
        )
        .select('scorecard_id', 'company_id', 'topic', 'score', 'corrected_by_id', 'corrected_at')
      const requests: Array<{
        interview_id: number
        asked_at: Date
        answered_at: Date | null
        changed: boolean | null
      }> = await trx
        .from('look_again_requests')
        .whereIn('interview_id', ids)
        .select('interview_id', 'asked_at', 'answered_at', 'changed')
      const cardOf = new Map(cards.map((card) => [card.interview_id, card]))
      const correctionsOf = groupBy(corrections, (row) => row.scorecard_id)
      const requestOf = new Map(requests.map((row) => [row.interview_id, row]))

      return interviews.flatMap((interview) => {
        const card = cardOf.get(interview.id)
        if (!card) return []
        const mine = (correctionsOf.get(card.id) ?? []).filter(
          // Those of other companies are nobody's business here.
          (row) => row.company_id === interview.companyId
        )
        const request = requestOf.get(interview.id)
        return scoringsOf(card).flatMap((scoring) =>
          scoring.topics.flatMap((topic, index) => {
            if (!wasAsked(topic)) return []
            const found = mine.find((row) => row.topic === index)
            const hidden = interview.askedForPerson
            const correction = hidden
              ? null
              : correctionOf(
                  found && {
                    score: found.score,
                    at: found.corrected_at,
                    byId: found.corrected_by_id,
                  },
                  scoring
                )
            const gap = topic.gap && GAP_WORDS[topic.gap]
            const counts = correction ? correction.score : topic.score
            return {
              applicationId: interview.applicationId,
              at: scoring.from,
              by: {
                model: scoring.model,
                own: isOwn(scoring.connectionName),
                instructions: scoring.instructions,
              },
              changed: correction?.about === 'this suggestion' && correction.score !== topic.score,
              cells: {
                interview: interview.kind,
                topic: index + 1,
                suggested: hidden ? 'not shown' : gap ? gap.suggested : topic.score,
                why_no_score: hidden ? 'the applicant asked for a person' : gap ? gap.why : null,
                scored_again_on: dayText(scoring.until),
                person_changed_it_to: correction && scoreWords(correction.score),
                changed_on: dayText(correction?.at ?? null),
                changed_by: correction && personOf(correction.byId),
                correction_was_about: correction && correction.about,
                score_that_counts: hidden || scoring.until ? null : scoreWords(counts),
                asked_to_look_again_on: dayText(request?.asked_at ?? null),
                answered_on: dayText(request?.answered_at ?? null),
                answer_changed_something: request?.answered_at
                  ? request.changed
                    ? 'yes'
                    : 'no'
                  : null,
              },
            }
          })
        )
      })
    },
  }),
}
