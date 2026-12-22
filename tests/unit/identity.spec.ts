import { test } from '@japa/runner'
import { badgeMonth, compareNames, nameWords, nextIdentityStatus, sameName } from '#domain/identity'

const document = (first: string | null, last: string | null) => ({ first, last })

test.group('compareNames', () => {
  test('{0} {1} is {2}')
    .with([
      ['Ana', 'Pop', 'Ana Pop'],
      ['ANA', 'POP', 'ana pop'],
      ['Ștefan', 'Țăran', 'Stefan Taran'],
      ['Jürgen', 'Müller', 'Juergen Mueller'],
      ['JUERGEN', 'MUELLER', 'Jürgen Müller'],
      ['Søren', 'Kjær', 'Soeren Kjaer'],
      ['Łukasz', 'Wójcik', 'Lukasz Wojcik'],
      ['Ana', 'Pop', 'Pop Ana'],
      ['Ana Maria', 'Pop', 'Ana Pop'],
      ['Ana', 'Pop', 'Ana Maria Pop'],
      ['Ana Maria', 'Pop', 'Ana M. Pop'],
      ['Jean-Pierre', 'Dupont', 'Jean Pierre Dupont'],
      ['Jean-Pierre', 'Dupont', 'Jeanpierre Dupont'],
      ['Sinéad', "O'Connor", 'Sinead O’Connor'],
      ['Sinéad', "O'Connor", 'Sinead OConnor'],
      ['María', 'García Márquez', 'Maria Garcia'],
      ['Ana', 'Pop', 'Ana Pop-Ionescu'],
      ['Juan', 'De La Cruz', 'Juan Delacruz'],
      ['', 'Suharto', 'Suharto'],
      [null, 'Suharto', 'Suharto'],
    ] as Array<[string | null, string | null, string]>)
    .run(({ assert }, [first, last, profile]) => {
      assert.equal(compareNames(document(first, last), profile), 'matches')
    })

  test('{0} {1} is not {2}')
    .with([
      ['Ana', 'Pop', 'Bogdan Pop'],
      ['Ana', 'Pop', 'Ana Ionescu'],
      ['Ana', 'Pop', 'Ana'],
      ['Ana Maria', 'Pop', 'Ana Maria'],
      ['Ana', 'Pop', 'A. Pop'],
      ['Ana Maria', 'Pop', 'Ana Ioana Pop'],
      ['Ana', 'Pop', 'Anastasia Popescu'],
      ['Ana', 'Pop', '???'],
    ] as Array<[string, string, string]>)
    .run(({ assert }, [first, last, profile]) => {
      assert.equal(compareNames(document(first, last), profile), 'differs')
    })

  test('a document without a readable name cannot be compared', ({ assert }) => {
    assert.equal(compareNames(document(null, null), 'Ana Pop'), 'unknown')
    assert.equal(compareNames(document(' ', '-'), 'Ana Pop'), 'unknown')
  })

  test('names outside the Latin alphabet are compared as they are', ({ assert }) => {
    assert.equal(compareNames(document('Анна', 'Попова'), 'Анна Попова'), 'matches')
    assert.deepEqual(nameWords('Анна-Мария'), ['анна', 'мария'])
  })
})

test.group('sameName', () => {
  test('only spelling, not another person', ({ assert }) => {
    assert.isTrue(sameName('ana pop', 'Ana  Pop'))
    assert.isTrue(sameName('Müller Jan', 'Jan Mueller'))
    assert.isFalse(sameName('Ana Pop', 'Ana Maria Pop'))
  })
})

test.group('nextIdentityStatus', () => {
  test('{current} hears {incoming} from the {source}: {result}')
    .with([
      { current: 'pending', incoming: 'processing', source: 'event', result: 'processing' },
      { current: 'processing', incoming: 'failed', source: 'event', result: 'failed' },
      { current: 'processing', incoming: 'verified', source: 'event', result: 'verified' },
      // Late and repeated events.
      { current: 'verified', incoming: 'processing', source: 'event', result: 'verified' },
      { current: 'verified', incoming: 'failed', source: 'provider', result: 'verified' },
      { current: 'verified', incoming: 'verified', source: 'event', result: 'verified' },
      { current: 'processing', incoming: 'pending', source: 'provider', result: 'processing' },
      { current: 'cancelled', incoming: 'processing', source: 'event', result: 'cancelled' },
      // A second attempt or the first one's late event: only the provider knows.
      { current: 'failed', incoming: 'processing', source: 'event', result: 'ask' },
      { current: 'failed', incoming: 'processing', source: 'provider', result: 'processing' },
      { current: 'failed', incoming: 'verified', source: 'event', result: 'verified' },
    ] as const)
    .run(({ assert }, { current, incoming, source, result }) => {
      assert.equal(nextIdentityStatus(current, incoming, source), result)
    })
})

test.group('badgeMonth', () => {
  test('month and year', ({ assert }) => {
    assert.equal(
      badgeMonth({ verifiedAt: '2026-12-31T23:30:00.000Z', name: 'matches' }),
      'December 2026'
    )
  })
})
