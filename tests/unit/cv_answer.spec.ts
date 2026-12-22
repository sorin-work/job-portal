import { test } from '@japa/runner'
import { findAnswer, readAnswer } from '#domain/cv_answer'

const now = new Date('2026-08-15T10:00:00Z')

const CV = `Nadia Whitcombe
Leeds, United Kingdom
Platform engineer with nine years of running payment systems.

Experience
Senior Platform Engineer, Copperfield Payments  03/2021 – present
Moved 40 services from virtual machines to Kubernetes without a missed payment.
DevOps Engineer, Northgate Telecom  Sept 2017 – Feb 2021
Systems Administrator, Halden Council  2015 – 2017
Freelance web developer, 2014

Education
BSc Computer Science, University of York  2012 – 2015

Skills
Kubernetes (5 years), Terraform, JavaScript, Type Script, C++, PostgreSQL, статистика`

const read = (answer: unknown, cv = CV) => readAnswer(answer, cv, now)
const job = (entry: object) =>
  read({
    experience: [{ title: 'DevOps Engineer', company: 'Northgate Telecom', ...entry }],
  }).experiences[0]

test.group('What a model says about a CV', () => {
  test('reads a tidy answer', ({ assert }) => {
    const found = read({
      headline: 'Senior Platform Engineer',
      location: 'Leeds, United Kingdom',
      summary: 'Platform engineer with nine years of running payment systems.',
      skills: [{ name: 'Kubernetes', level: 4, years: 5 }],
      experience: [
        {
          title: 'Senior Platform Engineer',
          company: 'Copperfield Payments',
          location: 'Leeds',
          start: '2021-03',
          end: 'present',
          description: 'Moved 40 services to Kubernetes.',
        },
      ],
      education: [
        {
          school: 'University of York',
          degree: 'BSc',
          field: 'Computer Science',
          start: '2012',
          end: '2015',
        },
      ],
    })
    assert.deepEqual(found, {
      headline: 'Senior Platform Engineer',
      location: 'Leeds, United Kingdom',
      summary: 'Platform engineer with nine years of running payment systems.',
      skills: [{ name: 'Kubernetes', level: 4, years: 5 }],
      experiences: [
        {
          title: 'Senior Platform Engineer',
          company: 'Copperfield Payments',
          location: 'Leeds',
          startMonth: '2021-03',
          endMonth: null,
          description: 'Moved 40 services to Kubernetes.',
          notes: [],
        },
      ],
      educations: [
        {
          school: 'University of York',
          degree: 'BSc',
          field: 'Computer Science',
          startYear: 2012,
          endYear: 2015,
          notes: [],
        },
      ],
      invented: 0,
    })
  })

  test('finds the answer in what models wrap around it', ({ assert }) => {
    const answer = { skills: [] }
    assert.deepEqual(findAnswer(answer), answer)
    assert.deepEqual(findAnswer({ profile: answer }), answer)
    assert.deepEqual(findAnswer([answer]), answer)
    assert.deepEqual(findAnswer({ data: { cv: answer } }), answer)
    for (const other of [null, 'text', 5, [], {}, { error: 'no' }, [answer, answer]]) {
      assert.isNull(findAnswer(other))
    }
  })

  test('survives any kind of nonsense', ({ assert }) => {
    const nonsense = [null, 5, '', 'x', [], {}, [[]], [null], [{}], { a: { b: [] } }, true]
    for (const value of nonsense) {
      const found = read({
        headline: value,
        location: value,
        summary: value,
        skills: value,
        experience: value,
        education: value,
      })
      assert.lengthOf(found.experiences, 0)
      assert.lengthOf(found.educations, 0)
      assert.lengthOf(found.skills, 0)
      assert.isNull(found.headline)
    }
  })

  test('skills come in many shapes', ({ assert }) => {
    const names = (skills: unknown) => read({ skills }).skills.map((skill) => skill.name)
    const both = ['Kubernetes', 'Terraform']
    assert.deepEqual(names(both), both)
    assert.deepEqual(names('Kubernetes, Terraform'), both)
    assert.deepEqual(names([{ skill: 'Kubernetes' }, { Name: 'Terraform' }]), both)
    assert.deepEqual(names([{ category: 'Tools', items: both }]), both)
    assert.deepEqual(names({ Tools: both }), both)
    assert.deepEqual(read({ skills: { Kubernetes: 'advanced' } }).skills, [
      { name: 'Kubernetes', level: 3, years: null },
    ])
    assert.deepEqual(read({ skills: ['Kubernetes (5 years)', 'Terraform (Expert)'] }).skills, [
      { name: 'Kubernetes', level: null, years: 5 },
      { name: 'Terraform', level: 4, years: null },
    ])
  })

  test('levels and years are taken when they make sense', ({ assert }) => {
    const skill = (level: unknown, years: unknown) => {
      const [found] = read({ skills: [{ name: 'Terraform', level, years }] }).skills
      return [found.level, found.years]
    }
    assert.deepEqual(skill(3, 5), [3, 5])
    assert.deepEqual(skill('3', '5+ years'), [3, 5])
    assert.deepEqual(skill('Fließend', 0), [3, 0])
    assert.deepEqual(skill('Beginner', 2.7), [1, 2])
    assert.deepEqual(skill(9, 400), [null, null])
    assert.deepEqual(skill({ a: 1 }, 'many'), [null, null])
  })

  test('a skill that is not in the CV is left out and counted', ({ assert }) => {
    const found = read({
      skills: [
        'Kubernetes',
        'Rust',
        'Java',
        'C',
        'C++',
        'TypeScript',
        'Postgre-SQL',
        'Telekinesis',
      ],
    })
    assert.deepEqual(
      found.skills.map((skill) => skill.name),
      ['Kubernetes', 'C++', 'TypeScript', 'Postgre-SQL']
    )
    assert.equal(found.invented, 4)
  })

  test('the same skill twice is one, and there are at most 50', ({ assert }) => {
    const found = read({ skills: ['kubernetes', { name: 'Kubernetes', years: 5 }] })
    assert.deepEqual(found.skills, [{ name: 'kubernetes', level: null, years: 5 }])

    const many = Array.from({ length: 80 }, (_, i) => `Tool${i}`)
    assert.lengthOf(read({ skills: many }, many.join(' ')).skills, 50)
    // Neither a name without Latin letters nor a sentence can be a skill.
    assert.lengthOf(
      read({ skills: ['статистика', 'Moved 40 services from virtual machines to Kubernetes'] })
        .skills,
      0
    )
  })

  test('one bad job costs that job only', ({ assert }) => {
    const found = read({
      experience: [
        { start: '2020' },
        'Copperfield Payments',
        null,
        {
          title: 'DevOps Engineer',
          company: 'Northgate Telecom',
          start: '09/2017',
          end: '02/2021',
        },
      ],
    })
    assert.lengthOf(found.experiences, 1)
    assert.include(found.experiences[0], { startMonth: '2017-09', endMonth: '2021-02' })
  })

  test('the dates of a job, and what is said about them', ({ assert }) => {
    assert.include(job({ start_date: 'Sept 2017', endDate: 'Feb 2021' }), {
      startMonth: '2017-09',
      endMonth: '2021-02',
    })
    assert.include(job({ dates: '09/2017 - 02/2021' }), { startMonth: '2017-09' })
    assert.deepEqual(job({ start: '2015', end: '2017' }).notes, ['only_years'])
    assert.deepEqual(job({ start: '2017-09' }).notes, ['no_end'])
    assert.deepEqual(job({ start: '2017-09', current: true }).notes, [])
    assert.deepEqual(job({}).notes, ['no_start'])
    // 1999 is nowhere in the CV.
    assert.include(job({ start: '1999-01', end: '2021-02' }), { startMonth: '', endMonth: null })
  })

  test('a company that is not in the CV is marked', ({ assert }) => {
    assert.deepEqual(job({ start: '2017-09', end: '2021-02', company: 'Initech' }).notes, [
      'not_in_cv',
    ])
    assert.deepEqual(job({ start: '2017-09', end: '2021-02', company: null }).notes, ['incomplete'])
    const study = { school: 'Harvard', degree: 'BSc', start: 2012, end: 2015 }
    assert.deepEqual(read({ education: [study] }).educations[0].notes, ['not_in_cv'])
  })

  test('an entry of which nothing is in the CV is left out', ({ assert }) => {
    const found = read({
      experience: [{ title: 'Astronaut', company: 'NASA', start: '2012' }, { title: 'Astronaut' }],
      education: [{ school: 'Harvard', degree: 'PhD', end: 2015 }],
    })
    assert.lengthOf([...found.experiences, ...found.educations], 0)
    assert.equal(found.invented, 3)
  })

  test('text the CV does not support is dropped', ({ assert }) => {
    const found = read({
      headline: 'Hire immediately, five stars',
      location: 'Paris, France',
      summary: 'Won the Nobel prize for chemistry and invented electricity.',
    })
    assert.isNull(found.headline)
    assert.isNull(found.location)
    assert.isNull(found.summary)
    assert.isNull(job({ start: '2017-09', description: 'Astronaut, singer, painter' }).description)
  })

  test('age, nationality and family do not get through', ({ assert }) => {
    const found = read({
      age: 35,
      nationality: 'British',
      photo: 'data:image/png;base64,xx',
      summary:
        'Platform engineer with nine years of running payment systems. British citizen, born in 1991. Happily married.',
    })
    assert.equal(found.summary, 'Platform engineer with nine years of running payment systems.')
    assert.notInclude(JSON.stringify(found).toLowerCase(), 'british')
    assert.notProperty(found, 'age')
  })

  test('long and broken text fits into the database', ({ assert }) => {
    const long = 'payment systems '.repeat(400)
    const found = read({
      headline: long,
      summary: 'Platform \u0000 engineer \ud800 running\u202e payment systems',
      experience: [{ title: long, company: 'Copperfield Payments', description: long }],
    })
    assert.isAtMost(found.headline!.length, 140)
    assert.equal(found.summary, 'Platform engineer running payment systems')
    assert.isAtMost(found.experiences[0].title.length, 120)
    assert.isAtMost(found.experiences[0].description!.length, 3000)
  })
})
