import { demoCandidates } from '#database/demo/demo_data'

type DemoCv = {
  summary: string
  skills: Array<[name: string, years?: number]>
  jobs: Array<{
    title: string
    company: string
    location: string
    start: string
    end: string
    description: string
  }>
  school: { school: string; degree: string; field: string; start: string; end: string }
}

/**
 * What the CVs of the demo candidates say. Some of it is on their profiles
 * already, some is new and some differs, as in life.
 */
const cvs: Record<(typeof demoCandidates)[number]['email'], DemoCv> = {
  'candidate@example.com': {
    summary: 'Backend developer who likes small services and fast reports.',
    skills: [['TypeScript', 6], ['PostgreSQL'], ['Node.js'], ['React'], ['Docker', 4], ['GraphQL']],
    jobs: [
      {
        title: 'Backend developer',
        company: 'Meridian Bikes',
        location: 'Utrecht',
        start: 'March 2022',
        end: 'present',
        description: 'The booking API and its database.',
      },
      {
        title: 'Junior developer',
        company: 'Blauwe Brug Software',
        location: 'Amersfoort',
        start: 'June 2020',
        end: 'February 2022',
        description: 'Internal tools in TypeScript.',
      },
      {
        title: 'Intern',
        company: 'Werkplaats Digitaal',
        location: 'Utrecht',
        start: '2019',
        end: '2020',
        description: 'Tests for a planning tool of the city.',
      },
    ],
    school: {
      school: 'Hogeschool Utrecht',
      degree: 'Bachelor',
      field: 'Software engineering',
      start: '2015',
      end: '2019',
    },
  },
  'mira.ionescu@example.com': {
    summary: 'I build pipelines that nobody has to think about.',
    skills: [['Python', 7], ['Airflow'], ['SQL'], ['dbt', 2], ['Kafka']],
    jobs: [
      {
        title: 'Data engineer',
        company: 'Carpat Retail',
        location: 'Bucharest',
        start: '02/2022',
        end: 'present',
        description: 'Runs the nightly pipelines for 120 shops.',
      },
    ],
    school: {
      school: 'University of Bucharest',
      degree: 'Master',
      field: 'Computer science',
      start: '2012',
      end: '2017',
    },
  },
  'tom.okafor@example.com': {
    summary: 'Senior engineer for systems that move things from one place to another.',
    skills: [['Node.js', 8], ['Go', 3], ['RabbitMQ'], ['PostgreSQL']],
    jobs: [
      {
        title: 'Senior engineer',
        company: 'Quayside Freight',
        location: 'London',
        start: 'August 2023',
        end: 'present',
        description: 'Tracking API and the queues behind it.',
      },
    ],
    school: {
      school: 'University of Leeds',
      degree: 'BSc',
      field: 'Physics',
      start: '2010',
      end: '2013',
    },
  },
  'lena.vogel@example.com': {
    summary: 'I design tools for people who look at tables all day.',
    skills: [['Figma', 6], ['User research'], ['Prototyping'], ['Design systems', 3]],
    jobs: [
      {
        title: 'Product designer',
        company: 'Hafenblick Analytics',
        location: 'Hamburg',
        start: '05/2021',
        end: 'present',
        description: 'Dashboards and the planning tool for port logistics.',
      },
      {
        title: 'UX designer',
        company: 'Studio Nordlicht',
        location: 'Kiel',
        start: '2017',
        end: '2021',
        description: 'Forms and flows for two insurance companies.',
      },
    ],
    school: {
      school: 'Muthesius University Kiel',
      degree: 'BA',
      field: 'Industrial design',
      start: '2013',
      end: '2017',
    },
  },
  'jonas.berg@example.com': {
    summary: 'Full stack developer with a weakness for good error messages.',
    skills: [['React', 5], ['Ruby on Rails', 4], ['PostgreSQL'], ['CSS']],
    jobs: [
      {
        title: 'Full stack developer',
        company: 'Fiskhamn Media',
        location: 'Gothenburg',
        start: 'January 2020',
        end: 'present',
        description: 'The subscription pages and what is behind them.',
      },
    ],
    school: {
      school: 'Chalmers University of Technology',
      degree: 'BSc',
      field: 'Information technology',
      start: '2016',
      end: '2019',
    },
  },
  'priya.nair@example.com': {
    summary: 'Nine years of Java, and TypeScript in every free hour.',
    skills: [['Java', 9], ['Spring Boot', 6], ['TypeScript', 1], ['Oracle']],
    jobs: [
      {
        title: 'Backend engineer',
        company: 'Maasoever Bank',
        location: 'Rotterdam',
        start: '09/2017',
        end: 'present',
        description: 'Payment services in Java and Spring Boot.',
      },
    ],
    school: {
      school: 'College of Engineering Trivandrum',
      degree: 'BTech',
      field: 'Computer science',
      start: '2011',
      end: '2015',
    },
  },
}

/** The lines of a demo CV, for `demoCvPdf`. */
export function demoCvLines(candidate: (typeof demoCandidates)[number]): string[] {
  const { summary, skills, jobs, school } = cvs[candidate.email]
  return [
    candidate.name,
    candidate.headline,
    candidate.location,
    '',
    summary,
    '',
    'Experience',
    ...jobs.flatMap((job) => [
      `${job.title}, ${job.company}, ${job.location}`,
      `${job.start} - ${job.end}`,
      job.description,
      '',
    ]),
    'Education',
    `${school.degree} ${school.field}, ${school.school}, ${school.start} - ${school.end}`,
    '',
    'Skills',
    skills.map(([name, years]) => (years ? `${name} (${years} years)` : name)).join(', '),
  ]
}

/**
 * What a model would say about a demo CV, for LLM_KIND=fake. Any other CV
 * gets a few skills, of which the app keeps those that stand in it.
 */
export function demoCvAnswer(cvText: string) {
  const candidate = demoCandidates.find(({ name }) => cvText.includes(name))
  if (!candidate) {
    return {
      skills: ['Python', 'Java', 'JavaScript', 'TypeScript', 'SQL', 'React', 'Docker', 'Excel'],
    }
  }
  const { summary, skills, jobs, school } = cvs[candidate.email]
  return {
    headline: candidate.headline,
    location: candidate.location,
    summary,
    // Models invent. The last one is in no demo CV, so it never arrives.
    skills: [...skills.map(([name, years]) => ({ name, years: years ?? null })), { name: 'COBOL' }],
    experience: jobs,
    education: [school],
  }
}
