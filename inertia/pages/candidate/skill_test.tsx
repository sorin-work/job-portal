import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { OnBreak, TimeChoice, minutesText, useTimeChoice } from '~/components/adjustments'
import { Button, Card } from '~/components/ui'
import RunningSkillTest, { type RunningAttempt } from '~/components/running_skill_test'
import { formatDay, type SkillTestInfo } from '~/components/skill_tests_card'
import { breakSeconds, type MoreTime } from '@domain/adjustments'
import { SKILL_TEST_WAIT_DAYS } from '@domain/skill_tests'

function Explanation({ test, timeChoice }: { test: SkillTestInfo; timeChoice: MoreTime }) {
  const [time, setTime] = useTimeChoice(timeChoice)
  const [starting, setStarting] = useState(false)
  const facts: Array<[string, string]> = [
    [
      'The test',
      `${test.questionCount} multiple-choice questions, ${test.needed} right ones to pass. Where several answers are right, all of them have to be ticked.`,
    ],
    [
      'The clock',
      `${test.minutes} minutes for all questions together; you can choose more below. It starts with the button and does not stop when you leave the page. You can take breaks, ${minutesText(breakSeconds(test.minutes))} in all, during which the questions are hidden and the clock is stopped.`,
    ],
    [
      'If the connection fails',
      `Every tick is saved, so you can reload the page and go on. If the time runs out while you are not connected and questions are still open, that try does not count and you can start again. This works once in ${SKILL_TEST_WAIT_DAYS} days.`,
    ],
    [
      'Who sees the result',
      'You. A test you did not pass stays between you and this site: companies are not told, and it changes nothing about your match with an advert. If you pass, you decide whether companies see it.',
    ],
    [
      'Another try',
      `${SKILL_TEST_WAIT_DAYS} days after a test you did not pass, with other questions as far as there are enough. A pass is valid for a year.`,
    ],
  ]
  return (
    <Card>
      <h2 className="mb-3 font-semibold">Before you start</h2>
      <dl className="space-y-3 text-sm">
        {facts.map(([term, text]) => (
          <div key={term}>
            <dt className="font-medium text-slate-700">{term}</dt>
            <dd className="text-slate-800">{text}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 border-t border-slate-200 pt-5">
        {!test.offered ? (
          <p className="text-sm text-slate-700">This test is not offered at the moment.</p>
        ) : test.startFrom ? (
          <p className="text-sm text-slate-700">
            You can take this test again from {formatDay(test.startFrom)}.
          </p>
        ) : (
          <div className="space-y-4">
            <TimeChoice minutes={test.minutes} value={time} onChange={setTime} />
            <Button
              type="button"
              disabled={starting}
              onClick={() =>
                router.post(`/skill-tests/${test.id}/start`, time, {
                  onStart: () => setStarting(true),
                  onFinish: () => setStarting(false),
                })
              }
            >
              Start the test
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}

const OUTCOMES = {
  passed: 'You passed',
  failed: 'Not passed this time',
  interrupted: 'This try does not count',
} as const

function LastResult({ test }: { test: SkillTestInfo }) {
  const [last] = test.results
  if (!last) return null
  return (
    <Card>
      <h2 className="mb-1 font-semibold">{OUTCOMES[last.status]}</h2>
      <p className="text-sm text-slate-700">
        {last.status === 'interrupted'
          ? 'The time ran out while your page was not connected, and some questions were still open. You can start again now.'
          : `${last.correct} of ${last.total} right on ${formatDay(last.finishedAt)}, ${last.needed} were needed.`}{' '}
        {last.status === 'failed' ? 'Nobody else is told.' : null}
      </p>
      <p className="mt-2 text-xs text-slate-500">
        We do not show which answers were right, because others get the same questions.
      </p>
    </Card>
  )
}

function Sharing({ test }: { test: SkillTestInfo }) {
  if (!test.validUntil) return null
  const showNewest = !test.shown || test.shownIsOlder
  const send = (shown: boolean) =>
    router.put(`/skill-tests/${test.id}/shown`, { shown }, { preserveScroll: true })
  return (
    <Card>
      <h2 className="mb-1 font-semibold">
        {test.shown ? 'Companies see that you passed' : 'Only you know that you passed'}
      </h2>
      <p className="mb-4 text-sm text-slate-700">
        {test.shown
          ? 'They see "Test passed" next to the skill on new applications, with the month, and in the talent pool if you are in it. It adds a little to your match.'
          : 'If you show it, companies see "Test passed" next to the skill on new applications, with the month, and in the talent pool if you are in it. It then adds a little to your match.'}{' '}
        They never see how many answers were right. Applications you send keep their copy if you
        change your mind.
      </p>
      {test.shownIsOlder ? (
        <p className="mb-4 text-sm text-slate-700">
          What they see is your earlier result. Show the new one, so that it does not run out.
        </p>
      ) : null}
      {test.onProfile ? null : (
        <p className="mb-4 text-sm text-slate-700">
          {test.name} is not among the skills on your{' '}
          <Link href="/profile" className="text-brand-700 underline">
            profile
          </Link>
          . Companies see the result only once it is.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {showNewest ? (
          <Button type="button" onClick={() => send(true)}>
            {test.shownIsOlder ? 'Show the new result' : 'Show it to companies'}
          </Button>
        ) : null}
        {test.shown ? (
          <Button type="button" variant="secondary" onClick={() => send(false)}>
            Stop showing it
          </Button>
        ) : null}
      </div>
    </Card>
  )
}

export default function SkillTestPage(props: {
  test: SkillTestInfo
  attempt: RunningAttempt | null
  timeChoice: MoreTime
}) {
  const { test, attempt } = props
  return (
    <AppLayout title={`Skill test: ${test.name}`}>
      <Link href="/skill-tests" className="text-sm text-brand-700 hover:underline">
        All skill tests
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">Skill test: {test.name}</h1>
      {attempt?.onBreak ? (
        <OnBreak
          what="The test"
          breakSecondsLeft={attempt.breakSecondsLeft}
          secondsLeft={attempt.secondsLeft}
          onBack={(done) =>
            router.post(`/skill-tests/attempts/${attempt.id}/back`, {}, { onFinish: done })
          }
        />
      ) : attempt ? (
        <RunningSkillTest key={attempt.id} attempt={attempt} />
      ) : (
        <div className="space-y-6">
          <LastResult test={test} />
          <Sharing test={test} />
          <Explanation test={test} timeChoice={props.timeChoice} />
        </div>
      )}
    </AppLayout>
  )
}
