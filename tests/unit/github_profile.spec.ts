import { test } from '@japa/runner'
import {
  chooseRepositories,
  cleanLink,
  readGithubAccount,
  suggestedSkills,
  type ListedRepository,
  type Repository,
} from '#domain/github_profile'

const listed = (name: string, some: Partial<ListedRepository> = {}): ListedRepository => ({
  name,
  fork: false,
  mirror: false,
  empty: false,
  createdAt: new Date('2020-02-01T00:00:00Z'),
  pushedAt: new Date('2024-05-01T00:00:00Z'),
  ...some,
})
const repository = (
  name: string,
  languages: Record<string, number>,
  some: Partial<ListedRepository> = {}
): Repository => ({
  ...listed(name, some),
  url: `https://github.com/mara/${name}`,
  languages,
})

test.group('Suggestions from repositories', () => {
  test('forks, mirrors and empty ones do not count, the latest are read', ({ assert }) => {
    const { chosen, ...counts } = chooseRepositories(
      [
        listed('old', { pushedAt: new Date('2019-01-01T00:00:00Z') }),
        listed('new'),
        listed('middle', { pushedAt: new Date('2022-01-01T00:00:00Z') }),
        listed('fork', { fork: true }),
        listed('mirror', { mirror: true }),
        listed('nothing', { empty: true }),
      ],
      2
    )
    assert.deepEqual(
      chosen.map((one) => one.name),
      ['new', 'middle']
    )
    assert.deepEqual(counts, { forks: 2, empty: 1, older: 1 })
  })

  test('names the evidence, and claims neither years nor a level', ({ assert }) => {
    const skills = suggestedSkills([
      repository('api', { Go: 90_000, Shell: 20_000, Makefile: 100 }),
      repository(
        'site',
        { TypeScript: 50_000, Go: 9_000 },
        {
          createdAt: new Date('2018-06-01T00:00:00Z'),
          pushedAt: new Date('2026-11-01T00:00:00Z'),
        }
      ),
      repository('hello', { Rust: 40 }),
    ])
    assert.deepEqual(
      skills.map(({ name, notes }) => [name, notes]),
      [
        ['Go', []],
        ['Rust', ['small_part']],
        ['TypeScript', []],
        ['Shell', ['small_part']],
      ]
    )
    assert.isTrue(skills.every(({ level, years }) => level === null && years === null))
    assert.deepEqual(skills[0].evidence, {
      main: 1,
      part: 1,
      repositories: [
        { name: 'api', url: 'https://github.com/mara/api', share: 82 },
        { name: 'site', url: 'https://github.com/mara/site', share: 15 },
      ],
      from: '2018-06',
      until: '2026-11',
    })
  })

  test('an account without repositories says so', ({ assert }) => {
    const result = readGithubAccount(
      { id: 7, url: 'https://github.com/mara', website: 'mara.example' },
      { read: [], forks: 3, empty: 0, older: 0, unreadable: 0 },
      new Date('2026-12-23T12:00:00Z')
    )
    assert.lengthOf(result.skills, 0)
    assert.include(result.remarks[0], 'no public repository of your own')
    assert.include(result.remarks[1], '3 forks')
    assert.deepEqual(result.links, [
      {
        url: 'https://github.com/mara',
        githubId: 7,
        confirmedAt: '2026-12-23T12:00:00.000Z',
      },
      { url: 'https://mara.example/', githubId: null, confirmedAt: null },
    ])
  })

  test('a website is a safe link or none: {0}')
    .with([
      ['example.com/me', 'https://example.com/me'],
      ['http://example.com', 'http://example.com/'],
      ['javascript:alert(1)', null],
      ['data:text/html,x', null],
      ['https://github.com@evil.example/', null],
      ['localhost', null],
      ['not a link', null],
      [`https://example.com/${'a'.repeat(300)}`, null],
      ['', null],
      [null, null],
    ] as Array<[string | null, string | null]>)
    .run(({ assert }, [typed, link]) => {
      assert.equal(cleanLink(typed), link)
    })
})
