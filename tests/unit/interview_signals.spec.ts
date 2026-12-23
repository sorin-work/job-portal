import { test } from '@japa/runner'
import {
  HOW_TO_READ_SIGNALS,
  NO_SIGNALS_AGREED,
  believable,
  describeSignals,
  forTeam,
  signalsNotice,
  type AnswerSignals,
} from '#domain/interview_signals'
import { INTERVIEW_TERMS, TERMS_WITH_SIGNALS, agreedTerms } from '#domain/interview'

const words = (signals: Partial<AnswerSignals>, characters = 1300) =>
  describeSignals(
    { openSeconds: 180, firstTextSeconds: 40, pastedCharacters: 0, timesAway: 0, ...signals },
    characters
  )

/** Words that turn a number into an opinion about the person. */
const JUDGING =
  /suspicio|cheat|dishonest|unusual|abnormal|normal|warning|flag|likely|probabl|only|just|already|very|too |fast|quick|slow|high|low\b|large|most|generated|\bAI\b|copied|integrity|risk|!|%/i

test.group('Interview signals: the facts in words', () => {
  test('says what was recorded', ({ assert }) => {
    assert.deepEqual(words({ pastedCharacters: 1200, timesAway: 2 }), [
      'The question was open for about 3 minutes.',
      'The first text came after about 40 seconds.',
      '1,200 of 1,300 characters pasted.',
      'The page was in the background 2 times.',
    ])
    assert.include(words({ timesAway: 1 }), 'The page was in the background once.')
    assert.include(words({ timesAway: 0 }), 'The page was in the background 0 times.')
  })

  test('{seconds} seconds are "{text}"')
    .with([
      { seconds: 0, text: 'less than 10 seconds' },
      { seconds: 9, text: 'less than 10 seconds' },
      { seconds: 10, text: 'about 10 seconds' },
      { seconds: 54, text: 'about 50 seconds' },
      { seconds: 55, text: 'about 1 minute' },
      { seconds: 89, text: 'about 1 minute' },
      { seconds: 90, text: 'about 2 minutes' },
      { seconds: 5400, text: 'about 90 minutes' },
    ])
    .run(({ assert }, { seconds, text }) => {
      assert.equal(words({ firstTextSeconds: seconds })[1], `The first text came after ${text}.`)
    })

  test('what is missing is not a zero', ({ assert }) => {
    assert.deepEqual(words({ pastedCharacters: null }), [
      'The question was open for about 3 minutes.',
      'The first text came after about 40 seconds.',
      'The page was in the background 0 times.',
      'Not recorded: pasted text.',
    ])
    assert.deepEqual(
      words({ openSeconds: null, firstTextSeconds: null, pastedCharacters: null, timesAway: null }),
      ['Not recorded: the time, the first text, pasted text, leaving the page.']
    )
  })

  test('ways to write that must read as ordinary: {way}')
    .with([
      { way: 'dictation', signals: { openSeconds: 45, firstTextSeconds: 2 } },
      {
        way: 'dictation that pastes',
        signals: { firstTextSeconds: 30, pastedCharacters: 1300, timesAway: 6 },
      },
      { way: 'a screen reader', signals: { openSeconds: 900, firstTextSeconds: 240 } },
      { way: 'slow typing', signals: { openSeconds: 1700, firstTextSeconds: 60 } },
      { way: 'a draft in another window', signals: { pastedCharacters: 1300, timesAway: 1 } },
    ])
    .run(({ assert }, { signals }) => {
      const facts = words(signals)
      // The same four sentences as for everybody, with other numbers in them.
      const shape = (list: string[]) =>
        list.map((fact) =>
          fact
            .replace(/less than \d+ seconds|about \d+ \w+/, 'T')
            .replace(/[\d,]+( times)?|once/g, 'N')
        )
      assert.deepEqual(shape(facts), shape(words({})))
      assert.notMatch(facts.join(' '), JUDGING)
    })

  test('no number brings an opinion, a total or a speed with it', ({ assert }) => {
    const some = [null, 0, 1, 7, 60, 999]
    for (const openSeconds of some) {
      for (const firstTextSeconds of some) {
        for (const pastedCharacters of some) {
          for (const timesAway of some) {
            const facts = words({ openSeconds, firstTextSeconds, pastedCharacters, timesAway }, 999)
            assert.notMatch(facts.join(' '), JUDGING)
            assert.isAtMost(facts.length, 4)
          }
        }
      }
    }
  })
})

test.group('Interview signals: what a browser claims', () => {
  const answer = { length: 100, openSeconds: 60 }
  const nothing = { firstTextSeconds: null, pastedCharacters: null, timesAway: null }

  test('takes what can be true', ({ assert }) => {
    const sent = { firstTextSeconds: 12, pastedCharacters: 100, timesAway: 3 }
    assert.deepEqual(believable(sent, answer), { openSeconds: 60, ...sent })
    // The clocks of the browser and the server are a little apart.
    assert.equal(believable({ firstTextSeconds: 63 }, answer).firstTextSeconds, 60)
    assert.equal(
      believable({ firstTextSeconds: 63 }, { length: 1, openSeconds: null }).firstTextSeconds,
      63
    )
  })

  test('anything else is not recorded: {$self}')
    .with([
      undefined,
      null,
      'signals',
      42,
      [],
      { firstTextSeconds: 66, pastedCharacters: 101, timesAway: 1000 },
      { firstTextSeconds: -1, pastedCharacters: -1, timesAway: -1 },
      { firstTextSeconds: 1.5, pastedCharacters: '7', timesAway: Number.NaN },
      { firstTextSeconds: {}, pastedCharacters: [1], timesAway: true },
      { firstTextSeconds: Infinity, pastedCharacters: 1e99, timesAway: null },
    ])
    .run(({ assert }, sent) => {
      assert.deepEqual(believable(sent, answer), { openSeconds: 60, ...nothing })
    })

  test('one bad number does not cost the others, and nothing else gets in', ({ assert }) => {
    assert.deepEqual(
      believable(
        {
          firstTextSeconds: 5,
          pastedCharacters: 'all',
          timesAway: 0,
          openSeconds: 1,
          verdict: 'x',
        },
        answer
      ),
      { openSeconds: 60, firstTextSeconds: 5, pastedCharacters: null, timesAway: 0 }
    )
  })
})

test.group('Interview signals: who is told what', () => {
  test('the notice names everything that is recorded, who sees it and what it is not', ({
    assert,
  }) => {
    assert.include(signalsNotice(null), 'the companies you attach the interview to')
    assert.notInclude(signalsNotice(null), 'null')
    const notice = signalsNotice('Northwind')
    for (const part of [
      'how long the question was open',
      'when the first text came',
      'how many characters were pasted',
      'in the background for more than 5 seconds',
      'No camera',
      'not which keys you press',
      'The team of Northwind sees',
      'and so do you',
      'The two times only you see',
      'no AI model',
      'no part of a score',
      'dictate',
      'screen reader',
      'take your time',
    ]) {
      assert.include(notice, part)
    }
  })

  test('the team reads that these are claims, and what is ordinary', ({ assert }) => {
    for (const part of ["candidate's browser", 'made to send anything', 'not how good it is']) {
      assert.include(HOW_TO_READ_SIGNALS, part)
    }
    for (const way of ['another program', 'dictation', 'screen reader', 'slow typing', 'phone']) {
      assert.include(HOW_TO_READ_SIGNALS, way)
    }
    assert.include(HOW_TO_READ_SIGNALS, 'How long an answer took is not shown')
    assert.include(NO_SIGNALS_AGREED, 'not told')
  })

  test('the team gets no times, and not even that they are missing', ({ assert }) => {
    const all = { openSeconds: 5000, firstTextSeconds: 900, pastedCharacters: 7, timesAway: 2 }
    assert.deepEqual(forTeam(all), { pastedCharacters: 7, timesAway: 2 })
    assert.isNull(forTeam(null))
    const same = describeSignals(forTeam(all)!, 100)
    assert.deepEqual(same, describeSignals(forTeam({ ...all, openSeconds: null })!, 100))
    assert.deepEqual(same, [
      '7 of 100 characters pasted.',
      'The page was in the background 2 times.',
    ])
  })

  test('an open page counts as the version it showed', ({ assert }) => {
    assert.isAtLeast(INTERVIEW_TERMS, TERMS_WITH_SIGNALS)
    assert.equal(agreedTerms(INTERVIEW_TERMS), INTERVIEW_TERMS)
    assert.equal(agreedTerms(2), 2)
    for (const sent of [undefined, null, 0, -1, 1.5, '3', INTERVIEW_TERMS + 1]) {
      assert.equal(agreedTerms(sent), 1)
    }
  })
})
