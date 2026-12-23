import { scaleOf, similarityOf, type Scale } from './meaning.js'

/**
 * Invented adverts, people and searches from eight lines of work. A new model
 * reads them first: how alike it finds those of one line, and those of two,
 * is the scale for everything that comes after. The two sides say the same in
 * different words, because that is what the model is there for. Changing them
 * changes the scale of models that are set up after that, not of others.
 */
export const MEANING_SAMPLES: Array<{ advert: string; profile: string; search: string }> = [
  {
    advert:
      'Fintech Backend Engineer\nGo, Kafka\nOur platform settles invoices for small shops. You build the services that charge cards, book every transfer in the ledger and talk to banks. You care about correctness and know how to run an API that must not lose money.',
    profile:
      'Server-side developer for payments\nJava, PostgreSQL\nSoftware developer. Built the checkout and billing systems of an online shop, reconciled transactions with the bank every night and handled refunds.',
    search: 'someone who built payment systems',
  },
  {
    advert:
      'Data Engineer\nPython, Airflow\nYou own the pipelines that bring sales and stock figures into our warehouse every hour, watch their quality, and prepare the tables our analysts and forecasting models read.',
    profile:
      'Analytics developer\nSQL, Spark, dbt\nETL developer. Loaded data from thirty sources into BigQuery overnight, modelled it for reporting and found out why numbers did not add up.',
    search: 'ETL and big data',
  },
  {
    advert:
      'Frontend Developer\nReact, CSS\nOur customers spend all day in the web app. You build its screens and components, make them fast in every browser and usable with a keyboard and a screen reader.',
    profile:
      'Web developer who cares about interfaces\nVue, JavaScript, HTML\nUI developer. Turned designs into accessible pages, built a component library and halved the loading time of the shop window.',
    search: 'accessible user interfaces',
  },
  {
    advert:
      'Site Reliability Engineer\nKubernetes, Terraform\nYou keep our clusters healthy, automate deployments, improve monitoring and alerts, and take part in the on-call rota.',
    profile:
      'DevOps engineer\nAWS, Docker, Ansible\nSystem administrator. Moved forty Linux servers to the cloud, wrote the infrastructure as code and was the one who got up when something was down at night.',
    search: 'cloud infrastructure and operations',
  },
  {
    advert:
      'Registered Nurse, Surgical Ward\nPatient care\nYou look after patients before and after their operation, give medication, dress wounds, write the care records and explain to families what happens next.',
    profile:
      'Hospital nurse\nWound care, first aid\nStaff nurse in intensive care. Monitored seriously ill people, prepared infusions and trained students on the ward.',
    search: 'experience on a hospital ward',
  },
  {
    advert:
      'Warehouse Shift Lead\nLogistics\nYou plan the evening shift, see that parcels are picked, packed and loaded on time, and look after the safety of fourteen colleagues and their forklifts.',
    profile:
      'Storekeeper and forklift driver\nInventory, order picking\nWarehouse worker. Received deliveries, kept the stock in order and loaded lorries, later as deputy foreman of the night crew.',
    search: 'parcel depot and lorries',
  },
  {
    advert:
      'Accountant\nBookkeeping\nYou prepare the monthly and yearly accounts, file the tax returns, check expenses and are the person the auditors talk to.',
    profile:
      'Financial controller\nIFRS, Excel, DATEV\nBookkeeper. Closed the books of three companies, prepared balance sheets and VAT reports and answered the questions of the tax office.',
    search: 'annual accounts and tax',
  },
  {
    advert:
      'Marketing Manager\nSEO, Content\nYou plan our campaigns, write for the blog and the newsletter, buy advertising and find out which of it brings customers.',
    profile:
      'Social media and brand specialist\nCopywriting, Google Ads\nCommunications officer. Ran campaigns on Instagram, wrote press releases and slogans and grew the audience of a museum.',
    search: 'campaigns and copywriting',
  },
]

/** In the order that `scalesFrom` expects their vectors. */
export const SAMPLE_TEXTS = MEANING_SAMPLES.flatMap(({ advert, profile, search }) => [
  advert,
  profile,
  search,
])

/** The scales of a model from its vectors of the samples, or null if it is no use. */
export function scalesFrom(vectors: number[][]): { profile: Scale; search: Scale } | null {
  const of = (kind: 0 | 1 | 2) => MEANING_SAMPLES.map((_, index) => vectors[index * 3 + kind])
  const compare = (left: number[][], right: number[][]) => {
    const pairs = left.flatMap((a, i) =>
      right.map((b, j) => ({ same: i === j, value: similarityOf(a, b) }))
    )
    const values = (same: boolean) =>
      pairs.filter((pair) => pair.same === same).map(({ value }) => value)
    return scaleOf(values(true), values(false))
  }
  const profile = compare(of(0), of(1))
  const search = compare(of(2), of(1))
  return profile && search && { profile, search }
}
