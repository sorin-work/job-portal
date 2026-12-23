import { test } from '@japa/runner'
import { matchScore } from '#domain/matching'
import {
  dayEndingAt,
  defaultStart,
  endOfDay,
  isDayOver,
  listNames,
  moveTo,
  offerProblem,
  offerTermsProblem,
  openPlaces,
  overlaps,
  projectAsks,
  projectProblems,
  projectSkills,
  projectState,
  unofferedPlaces,
} from '#domain/projects'

const now = new Date('2027-02-10T09:00:00Z')
const spring = { startsOn: '2027-03-01', endsOn: '2027-05-31' }

test.group('Projects: days', () => {
  test('a day counts until it is over in every time zone', ({ assert }) => {
    // Eleven at night in Hawaii on the 10th.
    assert.isFalse(isDayOver('2027-02-10', new Date('2027-02-11T09:00:00Z')))
    assert.isTrue(isDayOver('2027-02-10', new Date('2027-02-11T12:00:00Z')))
    assert.equal(dayEndingAt(endOfDay('2027-02-28')), '2027-02-28')
  })

  test('two periods that share a day overlap, also without an end', ({ assert }) => {
    assert.isTrue(overlaps(spring, { startsOn: '2027-05-31', endsOn: '2027-07-01' }))
    assert.isFalse(overlaps(spring, { startsOn: '2027-06-01', endsOn: null }))
    assert.isTrue(overlaps(spring, { startsOn: '2026-01-01', endsOn: null }))
    assert.isFalse(overlaps(spring, { startsOn: '2026-01-01', endsOn: '2027-02-28' }))
  })

  test('open, over, closed', ({ assert }) => {
    assert.equal(projectState({ closed: false, endsOn: null }, now), 'open')
    assert.equal(projectState({ closed: false, endsOn: '2027-02-10' }, now), 'open')
    assert.equal(projectState({ closed: false, endsOn: '2027-02-08' }, now), 'over')
    assert.equal(projectState({ closed: true, endsOn: '2027-02-08' }, now), 'closed')
  })

  test('who joins later starts after the last day to answer', ({ assert }) => {
    assert.isNull(defaultStart(spring, '2027-02-17'))
    assert.equal(defaultStart(spring, '2027-03-10'), '2027-03-11')
    assert.equal(defaultStart(spring, '2027-05-31'), '2027-05-31')
  })

  test('the terms of an offer stay inside the project', ({ assert }) => {
    const problem = (answerBy: string, startsOn: string | null = null, project = spring) =>
      offerTermsProblem(project, { answerBy, startsOn }, now)?.field ?? null
    assert.isNull(problem('2027-02-17'))
    assert.isNull(problem('2027-02-10', '2027-03-01'))
    assert.equal(problem('2027-02-09'), 'answerBy')
    assert.equal(problem('2027-03-20'), 'answerBy')
    assert.equal(problem('2027-02-17', '2027-02-28'), 'startsOn')
    assert.equal(problem('2027-02-17', '2027-06-01'), 'startsOn')
    assert.equal(
      problem('2027-02-17', null, { startsOn: '2027-01-01', endsOn: '2027-02-15' }),
      'answerBy'
    )
  })
})

test.group('Projects: places', () => {
  test('an offer does not hold a place, but is counted before asking more', ({ assert }) => {
    const counts = { places: 3, placed: 1, offered: 1, waiting: 0 }
    assert.equal(openPlaces(counts), 2)
    assert.equal(unofferedPlaces(counts), 1)
    assert.equal(unofferedPlaces({ ...counts, offered: 9 }), 0)
  })

  test('who can be offered a place', ({ assert }) => {
    const known = { place: null, application: 'new' as const, inPool: false }
    const at = (status: 'declined' | 'left' | 'ended' | 'removed', unanswered = 0) =>
      offerProblem({ ...known, place: { status, unanswered } })
    assert.isNull(offerProblem(known))
    assert.isNull(offerProblem({ ...known, application: 'hired' }))
    assert.equal(at('declined'), 'said no')
    assert.equal(at('left'), 'left the project')
    assert.isNull(at('ended', 1))
    assert.equal(at('ended', 2), 'has not answered twice')
    assert.isNull(at('removed'))
    assert.include(offerProblem({ ...known, application: 'withdrawn' })!, 'withdrew')
    assert.include(offerProblem({ ...known, application: 'rejected' })!, 'rejected')
    assert.include(offerProblem({ ...known, application: null })!, 'talent pool')
    assert.isNull(offerProblem({ ...known, application: null, inPool: true }))
  })

  test('moving on the waiting list', ({ assert }) => {
    assert.deepEqual(moveTo(['a', 'b', 'c'], 'c', 1), ['c', 'a', 'b'])
    assert.deepEqual(moveTo(['a', 'b', 'c'], 'a', 2), ['b', 'a', 'c'])
    assert.deepEqual(moveTo(['a', 'b', 'c'], 'a', 99), ['b', 'c', 'a'])
  })

  test('names in a sentence', ({ assert }) => {
    assert.equal(listNames([]), '')
    assert.equal(listNames(['Ana', 'Ben', 'Eva']), 'Ana, Ben and Eva')
    assert.equal(listNames(['Ana', 'Ben', 'Eva', 'Leo', 'Mia']), 'Ana, Ben and 3 more')
  })
})

test.group('Projects: skills', () => {
  test('each skill once, the required ones first', ({ assert }) => {
    const skills = projectSkills(
      ['React', ' postgresql ', 'PostgreSQL', 'Go'],
      [
        { tag: 'PostgreSQL', required: true, minYears: 2 },
        { tag: 'Rust', required: true },
      ]
    )
    assert.deepEqual(
      skills.map(({ name, required, minYears }) => [name, required, minYears]),
      [
        ['postgresql', true, 2],
        ['Go', false, null],
        ['React', false, null],
      ]
    )
  })

  test('matched like an advert, without years of work or place', ({ assert }) => {
    const asks = projectAsks(projectSkills(['Go'], [{ tag: 'Go', required: true }]))
    const match = matchScore(asks, { skills: [{ slug: 'go', years: null }], experiences: [] }, now)
    assert.isTrue(match.known)
    if (match.known) assert.equal(match.score, 100)
  })

  test('a project that is over before it begins is refused', ({ assert }) => {
    assert.property(
      projectProblems({ startsOn: '2027-03-02', endsOn: '2027-03-01', tags: [] }, now),
      'endsOn'
    )
    assert.property(
      projectProblems({ startsOn: '2027-01-01', endsOn: '2027-02-01', tags: [] }, now),
      'endsOn'
    )
    assert.deepEqual(projectProblems({ ...spring, tags: ['Go'] }, now), {})
  })
})
