import { test } from '@japa/runner'
import { hasWebAddress } from '#domain/mask'
import {
  SHARE_LIMITS,
  SHARE_PARTS,
  USUAL_CHOICE,
  countsAsVisit,
  dayAfter,
  describeChoice,
  endProblem,
  lineProblem,
  nameWithoutContacts,
  readChoice,
  sharedProfile,
  tidyLine,
  withoutContacts,
  type ShareableFacts,
} from '#domain/shared_profile'

const facts: ShareableFacts = {
  fullName: 'Ana Maria Pop',
  headline: 'Ana Pop, baker',
  skills: [{ name: 'Baking', level: 3, years: 4 }],
  experiences: [
    {
      title: 'Baker',
      company: 'Pop & Sons',
      location: 'Cluj',
      startMonth: '2020-01',
      endMonth: null,
      description: 'Bread. Call Ana.',
    },
  ],
  educations: [
    { school: 'Baking School', degree: null, field: null, startYear: 2015, endYear: 2017 },
  ],
  availability: {
    availableFrom: '2027-03-01',
    hoursPerWeek: 20,
    employmentTypes: ['part_time'],
    remotePolicies: ['onsite'],
    timeZone: 'Europe/Bucharest',
  },
  tests: [{ name: 'Pastry', month: '2026-11' }],
  identity: '2026-05',
  links: [{ url: 'https://github.com/anapop', confirmed: '2026-12' }],
}
const NOTHING = readChoice(null)
const ALL = readChoice({
  name: 'full',
  ...Object.fromEntries(Object.keys(SHARE_PARTS).map((part) => [part, true])),
})
const base = { facts, line: null, endsOn: '2027-01-31', today: '2027-01-01' }

const EMPTY = {
  name: null,
  headline: null,
  line: null,
  skills: [],
  experiences: [],
  educations: [],
  availability: [],
  checked: { tests: [], identity: null, links: [] },
  endsOn: '2027-01-31',
}

test.group('What a link shows', () => {
  test('with everything off there is the last day and nothing else', ({ assert }) => {
    assert.deepEqual(sharedProfile({ ...base, choice: NOTHING }), EMPTY)
  })

  test('with everything on it is this and no more', ({ assert }) => {
    assert.deepEqual(sharedProfile({ ...base, choice: ALL, line: 'Write to me' }), {
      name: 'Ana Maria Pop',
      headline: 'Ana Pop, baker',
      line: 'Write to me',
      skills: facts.skills,
      experiences: facts.experiences,
      educations: facts.educations,
      availability: [
        { label: 'Can start', value: '1 March 2027' },
        { label: 'Hours per week', value: '20' },
        { label: 'Employment', value: 'Part time' },
        { label: 'Place of work', value: 'On site' },
        { label: 'Time zone', value: 'Europe/Bucharest' },
      ],
      checked: {
        tests: facts.tests,
        identity: { month: '2026-05', nameShown: true },
        links: facts.links,
      },
      endsOn: '2027-01-31',
    })
  })

  test('what somebody holds back looks like what they do not have', ({ assert }) => {
    const nobody: ShareableFacts = {
      fullName: 'Ana Maria Pop',
      headline: null,
      skills: [],
      experiences: [],
      educations: [],
      availability: null,
      tests: [],
      identity: null,
      links: [],
    }
    assert.deepEqual(
      sharedProfile({ ...base, choice: { ...NOTHING, name: 'full' } }),
      sharedProfile({ ...base, facts: nobody, choice: ALL })
    )
  })

  test('things that find their way into the facts do not go out', ({ assert }) => {
    const more = {
      ...facts,
      email: 'secret-1',
      phone: 'secret-2',
      skills: [{ ...facts.skills[0], id: 1, source: 'cv', testPassed: 'secret-3' }],
      experiences: [{ ...facts.experiences[0], id: 'secret-4' }],
      educations: [{ ...facts.educations[0], source: 'secret-5' }],
      tests: [{ ...facts.tests[0], correct: 'secret-6' }],
      links: [{ ...facts.links[0], githubId: 'secret-7' }],
      availability: {
        ...facts.availability!,
        minPay: { amount: 987654, currency: 'EUR', period: 'year' },
        workPermits: [{ country: 'RO', needed: false }],
      },
    } as unknown as ShareableFacts
    assert.deepEqual(
      sharedProfile({ ...base, facts: more, choice: ALL }),
      sharedProfile({ ...base, choice: ALL })
    )
  })

  test('a name that is not shown whole is not in the texts either', ({ assert }) => {
    const first = sharedProfile({ ...base, choice: { ...ALL, name: 'first' } })
    assert.equal(first.name, 'Ana')
    assert.notInclude(JSON.stringify(first.experiences), 'Pop')
    assert.deepEqual(first.checked.identity, { month: '2026-05', nameShown: false })
    const none = sharedProfile({ ...base, choice: { ...ALL, name: 'none' } })
    assert.isNull(none.name)
    assert.equal(none.headline, '[removed], baker')
    assert.equal(none.experiences[0].description, 'Bread. Call [removed].')
    assert.equal(none.experiences[0].company, '[removed] & Sons')
  })

  test('descriptions need their own tick', ({ assert }) => {
    const page = sharedProfile({ ...base, choice: { ...NOTHING, experience: true } })
    assert.equal(page.experiences[0].title, 'Baker')
    assert.isNull(page.experiences[0].description)
    const alone = sharedProfile({ ...base, choice: { ...NOTHING, descriptions: true } })
    assert.deepEqual(alone.experiences, [])
  })

  test('little is shown unless somebody decides otherwise', ({ assert }) => {
    const on = Object.entries(USUAL_CHOICE).filter(([, value]) => value === true)
    assert.deepEqual(
      on.map(([part]) => part),
      ['headline', 'skills']
    )
    assert.equal(USUAL_CHOICE.name, 'first')
  })

  test('a stored choice that says less, or something odd, shows less', ({ assert }) => {
    assert.deepEqual(readChoice({ name: 'full', skills: true }), {
      ...NOTHING,
      name: 'full',
      skills: true,
    })
    assert.deepEqual(readChoice({ name: 'constructor', skills: 'yes', phone: true }), NOTHING)
    assert.deepEqual(readChoice('all'), NOTHING)
  })

  test('says in words what is chosen', ({ assert }) => {
    assert.equal(describeChoice(NOTHING), 'No name')
    assert.equal(describeChoice(USUAL_CHOICE), 'First name · Headline · Skills')
    assert.equal(describeChoice({ ...NOTHING, descriptions: true }), 'No name')
  })
})

test.group('Texts on a shared page', () => {
  test('ways to get in touch are taken out of the profile', ({ assert }) => {
    const text = withoutContacts(
      'Mail ana@example.com, call 0040 721 123 456 or see https://evil.example/login',
      null
    )
    assert.equal(text, 'Mail [removed], call [removed] or see [removed]')
    assert.equal(
      withoutContacts('Node.js, ASP.NET, @angular/core', null),
      'Node.js, ASP.NET, @angular/core'
    )
    assert.equal(withoutContacts('call 721123', '0721123'), 'call 721123')
  })

  test('a company can be called like its website', ({ assert }) => {
    assert.equal(nameWithoutContacts('booking.com', null), 'booking.com')
    assert.equal(nameWithoutContacts('Acme, see evil.com', null), 'Acme, see [removed]')
  })

  test('nothing turns the direction of the text around', ({ assert }) => {
    assert.equal(withoutContacts('a\u202Eb\u0007c\nd', null), 'abc\nd')
    assert.equal(tidyLine('  one\n two\u2066 \t three '), 'one two three')
  })

  test('the line takes an email address and no website', ({ assert }) => {
    for (const fine of ['ana@example.com', '+40 721 123 456', 'I know Node.js and ASP.NET.', '']) {
      assert.isNull(lineProblem(fine), fine)
    }
    for (const bad of [
      'https://evil.example',
      'WWW.EVIL.EXAMPLE',
      'evil.com/login',
      'Evil.Com',
      'ana@example.com or evil.io',
      'ev\u200Bil.com',
      'hxxp://evil',
    ]) {
      assert.isNotNull(lineProblem(bad), bad)
    }
    assert.isFalse(hasWebAddress('Ana.Maria@example.co.uk'))
  })
})

test.group('How long a link lasts', () => {
  test('from today to half a year', ({ assert }) => {
    const today = '2026-12-23'
    assert.isNull(endProblem(today, today))
    assert.isNull(endProblem(dayAfter(today, SHARE_LIMITS.maxDays), today))
    assert.isNotNull(endProblem(dayAfter(today, SHARE_LIMITS.maxDays + 1), today))
    assert.isNotNull(endProblem('2026-12-22', today))
    assert.isNotNull(endProblem('2027-02-30', today))
    assert.isNotNull(endProblem('', today))
  })
})

test.group('What counts as a visit', () => {
  const get = (userAgent?: string, purpose?: string, method = 'GET') =>
    countsAsVisit({ method, userAgent, purpose })
  const PHONE = 'Mozilla/5.0 (Linux; Android 13; CUBOT X30) AppleWebKit/537.36 Chrome/143.0 Mobile'

  test('a browser does', ({ assert }) => {
    assert.isTrue(get(PHONE))
    assert.isTrue(get('Mozilla/5.0 (Macintosh) Safari/605.1.15 Telegram-Android/11.3'))
  })

  test('a chat program that makes a preview does not', ({ assert }) => {
    for (const robot of [
      'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
      'TelegramBot (like TwitterBot)',
      'WhatsApp/2.23.20.0',
      'facebookexternalhit/1.1',
      'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
      'Mozilla/5.0 (Windows NT 6.1) SkypeUriPreview Preview/0.5',
      'LinkedInBot/1.0',
      'Mozilla/5.0 (compatible; Googlebot/2.1)',
      'curl/8.5.0',
    ]) {
      assert.isFalse(get(robot), robot)
    }
  })

  test('neither does a page fetched in advance, or only its headers', ({ assert }) => {
    assert.isFalse(get(PHONE, 'prefetch;prerender'))
    assert.isFalse(get(PHONE, undefined, 'HEAD'))
    assert.isFalse(get())
  })
})
