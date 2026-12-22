import { router } from '@inertiajs/react'
import { Button, Card } from '~/components/ui'
import {
  GENERAL_RETAKE_MONTHS,
  GENERAL_VALID_MONTHS,
  type GeneralField,
} from '@domain/general_interview'
import type { InterviewEnd } from '@domain/interview'

/**
 * What the interview page says differently when the interview is a general
 * one: there is no company behind it, and the readers are picked later.
 */
export type GeneralInterview = {
  field: GeneralField
  replaces: boolean
  shownOn: number
  counts: boolean
}

export const GENERAL_READERS =
  'the teams of companies read them where I attach the interview to an application'

/**
 * Takes the place of the facts about the one company that reads along, found
 * by their names, and says what is special. Facts without an entry here are
 * true for both kinds.
 */
export function generalFacts(
  facts: Array<[string, string]>,
  { replaces, shownOn }: GeneralInterview
): Array<[string, string]> {
  const instead: Record<string, string> = {
    'Who asks':
      'An AI model, a computer program and not a person. It gets the field, the topics and your answers, but not your name, your CV or your profile.',
    'Who reads it':
      'You, and the teams of the companies you pick: only where you attach the interview to an application, one by one. Nobody else is told that you took it. You can take it off an application again, but a team may have read it by then. A person decides about your applications, not a program.',
    'What a program does with your answers':
      'When the interview is over, an AI model may suggest a score from 1 to 5 for each topic, with a reason and quotes from your answers. It is told to ignore spelling and grammar. The companies you attach the interview to see these suggestions next to your answers. Each can correct them for itself, and no other company sees that. They move or reject nobody. You do not see them here, but you can ask a company for them and for an explanation.',
  }
  const applications = shownOn === 1 ? 'one application' : `${shownOn} applications`
  return [
    ...facts.map(([term, text]): [string, string] => [term, instead[term] ?? text]),
    [
      'How long it is good for',
      `You can attach it to applications for ${GENERAL_VALID_MONTHS} months. You can take it again once ${GENERAL_RETAKE_MONTHS === 1 ? 'a month' : `every ${GENERAL_RETAKE_MONTHS} months`}, counted from the start, also if you stop halfway.`,
    ],
    ...(replaces
      ? ([
          [
            'What happens to the one you have',
            `This one takes its place when it is over, also if the time runs out. The earlier one is then deleted with its scores, and companies are not told that there was one.${
              shownOn
                ? ` It is attached to ${applications}: those that are still open show the new one from then on. Take it off first where you do not want that.`
                : ''
            } If you stop halfway, the earlier one stays.`,
          ],
        ] as Array<[string, string]>)
      : []),
  ]
}

/** Instead of asking for a person: there is no team that could call. */
export function StopGeneral(props: { general: GeneralInterview; started: boolean }) {
  const { general, started } = props
  if (!started) return null
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Would you rather stop?</h2>
      <p className="mb-3 text-sm text-slate-600">
        What you wrote in this interview is deleted and no company learns of it.
        {general.replaces ? ' The one you took before stays as it is.' : ''} You can take it again a
        month after you started this one.
      </p>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          if (confirm('Stop the interview and delete what you wrote in it?')) {
            router.post(`/profile/interviews/${general.field}/stop`)
          }
        }}
      >
        Stop and delete
      </Button>
    </Card>
  )
}

/** The heading and the text when it is over. */
export function generalEnd(
  general: GeneralInterview,
  endReason: InterviewEnd | null
): [string, string] {
  if (general.counts) {
    return [
      endReason === 'time' ? 'The time is up' : 'Thank you, that was everything',
      `You can attach this interview to your applications for ${GENERAL_VALID_MONTHS} months. No company can read it where you do not.`,
    ]
  }
  if (endReason === 'technical') {
    return [
      'The interview had to stop',
      'The AI model failed too often. That is not your fault. No company sees this interview, and you can take it again right away.',
    ]
  }
  return [
    'This interview is closed',
    'It ended before there was enough to show. No company sees it, and an earlier one is still valid if you had one.',
  ]
}
