/**
 * Text for the demo seeder: companies and adverts that read like real ones.
 */

export const demoCompanies = [
  {
    key: 'harbour',
    name: 'Harbour Analytics',
    website: 'https://harbour-analytics.example',
    location: 'Rotterdam, Netherlands',
    about:
      'We build forecasting tools for ports and shipping companies. Around 60 people, half of them engineers, with an office by the water and a lot of remote colleagues.',
  },
  {
    key: 'tidewater',
    name: 'Tidewater Health',
    website: 'https://tidewater-health.example',
    location: 'Dublin, Ireland',
    about:
      'Appointment booking and patient records for small clinics. We care about privacy and boring, reliable software.',
  },
  {
    key: 'larch',
    name: 'Larch & Stone Studio',
    website: null,
    location: 'Cluj-Napoca, Romania',
    about: 'A product studio of twelve people. We design and build web apps for other companies.',
  },
  {
    key: 'fernway',
    name: 'Fernway Logistics',
    website: 'https://fernway.example',
    location: 'Leeds, United Kingdom',
    about: 'Same-day delivery for independent shops across the north of England.',
  },
] as const

type DemoJob = {
  company: (typeof demoCompanies)[number]['key']
  title: string
  location: string | null
  remotePolicy: 'onsite' | 'hybrid' | 'remote'
  employmentType: 'full_time' | 'part_time' | 'contract' | 'temporary' | 'internship'
  seniority: 'junior' | 'mid' | 'senior' | 'lead'
  salary: [number | null, number | null, string, 'year' | 'month' | 'hour'] | null
  tags: string[]
  daysAgo: number
  status?: 'draft' | 'published' | 'closed'
  intro: string
  duties: string[]
  needs: string[]
}

export const demoJobs: DemoJob[] = [
  {
    company: 'harbour',
    title: 'Senior Backend Engineer (TypeScript)',
    location: 'Rotterdam',
    remotePolicy: 'hybrid',
    employmentType: 'full_time',
    seniority: 'senior',
    salary: [70000, 85000, 'EUR', 'year'],
    tags: ['TypeScript', 'Node.js', 'PostgreSQL'],
    daysAgo: 2,
    intro:
      'Our forecasting API answers a few million requests a day for port planners. You will join the team of five that owns it.',
    duties: [
      'Design and build new endpoints together with the data science team',
      'Keep the PostgreSQL schema and queries fast as the data grows',
      'Review code and help two junior colleagues grow',
    ],
    needs: [
      'Several years of building backend services in TypeScript or a similar language',
      'Good SQL and an interest in how databases plan queries',
      'Clear writing, since half the team works remotely',
    ],
  },
  {
    company: 'harbour',
    title: 'Data Engineer',
    location: 'Rotterdam',
    remotePolicy: 'remote',
    employmentType: 'full_time',
    seniority: 'mid',
    salary: [55000, 68000, 'EUR', 'year'],
    tags: ['Python', 'Airflow', 'PostgreSQL'],
    daysAgo: 5,
    intro: 'We move ship positions, weather and port calls into one warehouse every few minutes.',
    duties: [
      'Build and run the pipelines that feed our models',
      'Find and fix bad data before it reaches a forecast',
      'Work with customers when their feeds change',
    ],
    needs: [
      'Python and SQL',
      'Experience with a scheduler such as Airflow',
      'Patience with messy data',
    ],
  },
  {
    company: 'harbour',
    title: 'Product Designer',
    location: 'Rotterdam',
    remotePolicy: 'hybrid',
    employmentType: 'part_time',
    seniority: 'mid',
    salary: [3200, 3800, 'EUR', 'month'],
    tags: ['Figma', 'UX research'],
    daysAgo: 9,
    intro: 'Three days a week, designing the planning screens our customers use all day.',
    duties: [
      'Interview planners and turn what you learn into designs',
      'Work closely with two frontend engineers',
    ],
    needs: ['A portfolio with work on dense, data-heavy screens', 'Comfort with Figma'],
  },
  {
    company: 'harbour',
    title: 'Engineering Manager',
    location: 'Rotterdam',
    remotePolicy: 'hybrid',
    employmentType: 'full_time',
    seniority: 'lead',
    salary: null,
    tags: ['Leadership'],
    daysAgo: 1,
    status: 'draft',
    intro: 'Lead the platform team of six engineers.',
    duties: ['Hire, coach and support the team', 'Plan the work with product'],
    needs: ['Experience managing engineers', 'A technical background'],
  },
  {
    company: 'tidewater',
    title: 'Frontend Developer (React)',
    location: 'Dublin',
    remotePolicy: 'hybrid',
    employmentType: 'full_time',
    seniority: 'mid',
    salary: [55000, 65000, 'EUR', 'year'],
    tags: ['React', 'TypeScript', 'Accessibility'],
    daysAgo: 3,
    intro:
      'Clinic staff use our booking screens all day. They need to be fast, clear and accessible.',
    duties: [
      'Build features in our React and TypeScript app',
      'Test with real clinic staff and screen reader users',
      'Improve our component library',
    ],
    needs: ['Solid React and TypeScript', 'Knowledge of accessibility practice'],
  },
  {
    company: 'tidewater',
    title: 'Site Reliability Engineer',
    location: null,
    remotePolicy: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    salary: [75000, 90000, 'EUR', 'year'],
    tags: ['Kubernetes', 'Terraform', 'PostgreSQL'],
    daysAgo: 12,
    intro:
      'Clinics cannot work when we are down. Help us keep it that way, from anywhere in Europe.',
    duties: [
      'Own our Kubernetes clusters and Terraform',
      'Take part in a calm, well-paid on-call rota',
    ],
    needs: ['Operating production systems', 'Linux, networking and PostgreSQL basics'],
  },
  {
    company: 'tidewater',
    title: 'Customer Support Specialist',
    location: 'Dublin',
    remotePolicy: 'onsite',
    employmentType: 'full_time',
    seniority: 'junior',
    salary: [32000, 36000, 'EUR', 'year'],
    tags: ['Support'],
    daysAgo: 20,
    intro: 'Help clinic staff by phone and email when something does not work as they expect.',
    duties: [
      'Answer questions from clinics',
      'Write help articles',
      'Report bugs to the engineers',
    ],
    needs: ['Friendly, clear English', 'Interest in software'],
  },
  {
    company: 'tidewater',
    title: 'Privacy Counsel',
    location: 'Dublin',
    remotePolicy: 'hybrid',
    employmentType: 'contract',
    seniority: 'senior',
    salary: [75, 95, 'EUR', 'hour'],
    tags: ['GDPR', 'Legal'],
    daysAgo: 40,
    status: 'closed',
    intro: 'A six month contract to review our data processing agreements.',
    duties: ['Review contracts with clinics'],
    needs: ['Qualified lawyer with GDPR experience'],
  },
  {
    company: 'larch',
    title: 'Full Stack Developer',
    location: 'Cluj-Napoca',
    remotePolicy: 'hybrid',
    employmentType: 'full_time',
    seniority: 'mid',
    salary: [9000, 13000, 'RON', 'month'],
    tags: ['React', 'Node.js', 'PostgreSQL'],
    daysAgo: 4,
    intro: 'Build web apps for our clients, from the first sketch to the release and beyond.',
    duties: ['Work across frontend and backend', 'Talk to clients directly'],
    needs: ['Experience with React and a backend framework', 'Good spoken English'],
  },
  {
    company: 'larch',
    title: 'Junior Developer',
    location: 'Cluj-Napoca',
    remotePolicy: 'onsite',
    employmentType: 'full_time',
    seniority: 'junior',
    salary: [5500, 7000, 'RON', 'month'],
    tags: ['JavaScript', 'Mentoring'],
    daysAgo: 7,
    intro: 'Your first or second job in software, with a mentor and time to learn.',
    duties: ['Fix bugs and build small features', 'Pair with senior colleagues'],
    needs: ['Some JavaScript, from school, a course or your own projects'],
  },
  {
    company: 'larch',
    title: 'Design Intern',
    location: 'Cluj-Napoca',
    remotePolicy: 'onsite',
    employmentType: 'internship',
    seniority: 'junior',
    salary: [3500, null, 'RON', 'month'],
    tags: ['Figma'],
    daysAgo: 15,
    intro: 'Three months with our two designers, working on real client projects.',
    duties: ['Help with research and wireframes'],
    needs: ['Studying design or a related subject'],
  },
  {
    company: 'fernway',
    title: 'Warehouse Team Lead',
    location: 'Leeds',
    remotePolicy: 'onsite',
    employmentType: 'full_time',
    seniority: 'lead',
    salary: [34000, 38000, 'GBP', 'year'],
    tags: ['Logistics', 'Leadership'],
    daysAgo: 6,
    intro: 'Run the evening shift at our Leeds hub, with a team of fourteen.',
    duties: ['Plan the shift and keep parcels moving', 'Look after the safety of the team'],
    needs: ['Experience leading a warehouse team', 'Forklift licence is a plus'],
  },
  {
    company: 'fernway',
    title: 'Delivery Driver',
    location: 'Leeds',
    remotePolicy: 'onsite',
    employmentType: 'temporary',
    seniority: 'junior',
    salary: [13, 15, 'GBP', 'hour'],
    tags: ['Driving', 'Logistics'],
    daysAgo: 2,
    intro: 'Busy season help from November to January, in our electric vans.',
    duties: ['Deliver parcels to shops and homes around Leeds'],
    needs: ['A full UK driving licence'],
  },
  {
    company: 'fernway',
    title: 'Mobile Developer (Kotlin)',
    location: 'Leeds',
    remotePolicy: 'remote',
    employmentType: 'contract',
    seniority: 'senior',
    salary: [55, 70, 'GBP', 'hour'],
    tags: ['Kotlin', 'Android'],
    daysAgo: 10,
    intro: 'Rebuild the Android app our drivers use, on a twelve month contract.',
    duties: ['Rewrite the driver app in Kotlin', 'Make it work offline'],
    needs: ['Several Android apps in production', 'Kotlin and Jetpack Compose'],
  },
]

export function demoDescription(job: DemoJob) {
  return [
    job.intro,
    '',
    '## What you will do',
    '',
    ...job.duties.map((line) => `- ${line}`),
    '',
    '## What we are looking for',
    '',
    ...job.needs.map((line) => `- ${line}`),
    '',
    '## How to apply',
    '',
    'Send us your CV and a few lines about why this job interests you. We answer every application within two weeks.',
  ].join('\n')
}
