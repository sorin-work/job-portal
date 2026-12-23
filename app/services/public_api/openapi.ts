import { API_REQUESTS_PER_MINUTE, PAGE_SIZE, type ApiScope } from '#domain/public_api'
import { JOB_STATUSES } from '#domain/job_options'
import { WHAT_A_PIECE_HOLDS, WORK_LIMITS } from '#domain/work_checks'
import {
  EMPLOYMENT,
  JOB_STATES,
  LEVELS,
  STAGE_NAMES,
  WORKPLACES,
} from '#presenters/public_api_presenter'
import { absoluteUrl } from '#services/links'
import { API_ERRORS } from '#services/public_api/errors'

/**
 * The description of the API that programs read (OpenAPI 3.1), served at
 * /api/v1/openapi.json. Written by hand; tests/functional/public_api.spec.ts
 * compares it with the routes and with what they really answer.
 */

type Schema = Record<string, unknown>

const text: Schema = { type: 'string' }
const maybeText: Schema = { type: ['string', 'null'] }
const id: Schema = { type: 'integer', minimum: 1 }
const maybeNumber: Schema = { type: ['integer', 'null'] }
const yesNo: Schema = { type: 'boolean' }
const time: Schema = { type: 'string', format: 'date-time' }
const maybeTime: Schema = { type: ['string', 'null'], format: 'date-time' }
const list = (items: Schema): Schema => ({ type: 'array', items })
const oneOf = (names: Record<string, string>): Schema => ({ enum: Object.values(names) })
const said = (description: string, schema: Schema): Schema => ({ ...schema, description })
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` })

/** Every field is always there, null when there is nothing to say. */
const object = (properties: Record<string, Schema>): Schema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const maybe = (schema: Schema): Schema => ({ ...schema, type: ['object', 'null'] })

const jobSummary = {
  id,
  title: text,
  state: oneOf(JOB_STATES),
  listed: said('Whether visitors of the site find it right now.', yesNo),
  url: said('The public page.', text),
  location: maybeText,
  workplace: oneOf(WORKPLACES),
  employment_type: oneOf(EMPLOYMENT),
  level: oneOf(LEVELS),
  salary: maybe(
    object({
      min: maybeNumber,
      max: maybeNumber,
      currency: said('ISO 4217', text),
      per: { enum: ['year', 'month', 'hour', null] },
    })
  ),
  skills: list(object({ name: text, required: yesNo, min_years: maybeNumber })),
  client: said('For whom the company looks, if it says so on the advert.', maybeText),
  created_at: time,
  updated_at: time,
  published_at: maybeTime,
  ends_at: maybeTime,
  closed_at: maybeTime,
}

const applicationSummary = {
  id,
  job_id: id,
  stage: oneOf(STAGE_NAMES),
  applied_at: time,
  updated_at: time,
  withdrawn_at: maybeTime,
  erased_at: said('When the candidate deleted their account. Delete your copy.', maybeTime),
  url: said('The page for the team of the company.', text),
  personal_data: said(
    'If it is not "included", everything about the person is null or empty: "erased" after the candidate deleted their account, "on_site_only" for applications from before candidates were told about the API.',
    { enum: ['included', 'erased', 'on_site_only'] }
  ),
  candidate: maybe(object({ name: text, email: maybeText, phone: maybeText, headline: maybeText })),
}

const applicationDetail = {
  cover_letter: maybeText,
  answers: said(
    'To the questions of the advert; "yes" or "no" for questions of the kind yes_no.',
    list(object({ question: text, answer: text }))
  ),
  profile: said(
    'As it was when they applied.',
    maybe(
      object({
        skills: list(
          object({
            name: text,
            level: said('1 beginner to 4 expert, as the candidate sees it.', maybeNumber),
            years: maybeNumber,
          })
        ),
        experience: list(
          object({
            title: text,
            company: text,
            location: maybeText,
            start_month: said('Such as 2021-03.', text),
            end_month: said('Null while they work there.', maybeText),
            description: maybeText,
          })
        ),
        education: list(
          object({
            school: text,
            degree: maybeText,
            field: maybeText,
            start_year: maybeNumber,
            end_year: maybeNumber,
          })
        ),
        links: said('Addresses the candidate put on their profile.', list(text)),
      })
    )
  ),
  availability: maybe(
    object({
      available_from: said('A day. In the past it means right away.', maybeText),
      hours_per_week: maybeNumber,
      employment_types: list(oneOf(EMPLOYMENT)),
      workplaces: list(oneOf(WORKPLACES)),
      time_zone: said('An IANA name.', maybeText),
      work_permits: list(
        object({
          country: said('ISO 3166, or EU for all of it.', text),
          needed: said('Whether they would need a permit to work there.', yesNo),
        })
      ),
    })
  ),
  cv: said('The file is at /applications/{id}/cv.', maybe(object({ file_name: text }))),
}

const answerWith = (description: string, schema: Schema) => ({
  description,
  headers: Object.fromEntries(
    ['limit', 'remaining', 'reset'].map((name) => [
      `x-ratelimit-${name}`,
      { $ref: `#/components/headers/ratelimit_${name}` },
    ])
  ),
  content: { 'application/json': { schema } },
})
const pageOf = (name: string) =>
  object({
    data: list(ref(name)),
    next_cursor: said('Send it as "cursor" for the next page. Null on the last one.', maybeText),
  })
const problem = (name: string) => ({ $ref: `#/components/responses/${name}` })
const inQuery = (name: string, schema: Schema, description: string) => ({
  name,
  in: 'query',
  required: false,
  schema,
  description,
})
const idInPath = { name: 'id', in: 'path', required: true, schema: id }

const paging = [
  inQuery(
    'limit',
    { type: 'integer', minimum: 1, maximum: PAGE_SIZE.max, default: PAGE_SIZE.default },
    'Records per page.'
  ),
  inQuery('cursor', text, 'The next_cursor of the page before.'),
  inQuery('updated_since', time, 'Only what is new or has changed since then, inclusive.'),
]

const operation = (
  scope: ApiScope,
  about: { operationId: string; summary: string; parameters?: object[] },
  description: string,
  schema: Schema,
  problems: Record<string, object> = {}
) => ({
  ...about,
  description: `Needs the scope \`${scope}\`.`,
  security: [{ token: [scope] }],
  responses: {
    200: answerWith(description, schema),
    400: problem('invalid_request'),
    401: problem('no_valid_token'),
    403: problem('not_allowed'),
    429: problem('rate_limited'),
    ...problems,
  },
})

/** What a program sends. Here not every field has to be there. */
const newPiece: Schema = {
  type: 'object',
  properties: {
    id: said(
      'What you call it, the same whenever you send it. A piece that is here already is not stored twice.',
      { type: 'string', minLength: 1, maxLength: WORK_LIMITS.id }
    ),
    place_id: said(
      'Whose work it is: the number of their place, from the page about checking the work.',
      id
    ),
    application_id: said(
      'Instead of place_id: the application they got the place through. One of the two is needed.',
      id
    ),
    title: said('Or a number, in one line.', {
      type: 'string',
      minLength: 1,
      maxLength: WORK_LIMITS.title,
    }),
    text: said('Plain text. A piece needs a text or a url, or both.', {
      type: ['string', 'null'],
      maxLength: WORK_LIMITS.text,
    }),
    url: said('Where the work is. It is never fetched; the reviewer opens it.', {
      type: ['string', 'null'],
      format: 'uri',
      maxLength: WORK_LIMITS.url,
    }),
  },
  required: ['id', 'title'],
  additionalProperties: false,
}

export function openApi() {
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: ref('Error') } },
  })
  const header = (description: string) => ({ description, schema: { type: 'integer' } })
  return {
    openapi: '3.1.0',
    info: {
      title: 'job-portal API',
      version: '1',
      description:
        'Read access to the adverts and applications of one company. Fields and values may be added; those that are here stay. The API writes one thing: work of a project, to be checked.',
    },
    servers: [{ url: absoluteUrl('/api/v1') }],
    paths: {
      '/jobs': {
        get: operation(
          'jobs:read',
          {
            operationId: 'listJobs',
            summary: 'Adverts of the company, the newest first',
            parameters: [...paging, inQuery('state', { enum: [...JOB_STATUSES] }, 'Only these.')],
          },
          'A page of adverts',
          pageOf('JobSummary')
        ),
      },
      '/jobs/{id}': {
        get: operation(
          'jobs:read',
          { operationId: 'getJob', summary: 'One advert', parameters: [idInPath] },
          'The advert',
          object({ data: ref('Job') }),
          { 404: problem('not_found') }
        ),
      },
      '/applications': {
        get: operation(
          'applications:read',
          {
            operationId: 'listApplications',
            summary: 'Applications to the company, the newest first',
            parameters: [
              ...paging,
              inQuery('job_id', id, 'Only for this advert.'),
              inQuery('stage', oneOf(STAGE_NAMES), 'Only in this stage.'),
            ],
          },
          'A page of applications',
          pageOf('ApplicationSummary')
        ),
      },
      '/applications/{id}': {
        get: operation(
          'applications:read',
          { operationId: 'getApplication', summary: 'One application', parameters: [idInPath] },
          'The application',
          object({ data: ref('Application') }),
          { 404: problem('not_found') }
        ),
      },
      '/applications/{id}/cv': {
        get: operation(
          'cvs:read',
          {
            operationId: 'getApplicationCv',
            summary: 'Where the CV can be downloaded for five minutes',
            parameters: [idInPath],
          },
          'A link that works without a token, for as long as the token that asked for it does',
          object({
            data: object({
              file_name: text,
              content_type: { enum: ['application/pdf'] },
              url: text,
              expires_at: time,
            }),
          }),
          { 404: problem('not_found'), 410: problem('erased') }
        ),
      },
      '/projects/{id}/pieces': {
        post: {
          ...operation(
            'work:write',
            {
              operationId: 'sendPieces',
              summary: 'Send in work of a project, to be checked',
              parameters: [idInPath],
            },
            'All of them are here now. Whether one was drawn for a review is not said',
            object({
              data: object({
                pieces: list(
                  object({
                    id: said('As you sent it, in the same order.', text),
                    result: said('"unchanged" if it was here already.', {
                      enum: ['created', 'unchanged'],
                    }),
                  })
                ),
              }),
            }),
            {
              404: problem('not_found'),
              409: problem('not_possible_now'),
              413: problem('too_large'),
            }
          ),
          description: `Needs the scope \`work:write\`. All pieces of a request are stored or none, and sending the same ones again changes nothing. ${WHAT_A_PIECE_HOLDS}`,
          requestBody: {
            required: true,
            description: 'Not more than 1 MB.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    pieces: {
                      type: 'array',
                      items: ref('NewPiece'),
                      minItems: 1,
                      maxItems: WORK_LIMITS.request,
                    },
                  },
                  required: ['pieces'],
                  additionalProperties: false,
                },
              },
            },
          },
        },
      },
      '/openapi.json': {
        get: {
          operationId: 'getDescription',
          summary: 'This description',
          security: [],
          responses: {
            200: { description: 'OpenAPI 3.1', content: { 'application/json': {} } },
          },
        },
      },
    },
    components: {
      securitySchemes: { token: { type: 'http', scheme: 'bearer' } },
      schemas: {
        JobSummary: object(jobSummary),
        Job: object({
          ...jobSummary,
          description: said('Markdown', text),
          questions: list(
            object({ question: text, kind: { enum: ['text', 'yes_no'] }, required: yesNo })
          ),
        }),
        ApplicationSummary: object(applicationSummary),
        Application: object({ ...applicationSummary, ...applicationDetail }),
        NewPiece: newPiece,
        Error: object({
          error: {
            type: 'object',
            properties: {
              code: said('For programs. Codes may be added.', { enum: Object.keys(API_ERRORS) }),
              message: said('For people. The words may change.', text),
              parameter: said('The parameter it is about, if it is about one.', text),
            },
            required: ['code', 'message'],
            additionalProperties: false,
          },
        }),
      },
      headers: {
        ratelimit_limit: header(
          `Requests a minute for this token, at present ${API_REQUESTS_PER_MINUTE}`
        ),
        ratelimit_remaining: header('How many of them are left'),
        ratelimit_reset: header('Seconds until there are as many as in the beginning'),
      },
      responses: {
        invalid_request: error('A parameter is wrong or unknown, or a token is in the address'),
        no_valid_token: error('No token, or one that does not work (any more)'),
        not_allowed: error('The token does not have the scope, or the company is suspended'),
        not_found: error('There is no such record in this company'),
        erased: error('The candidate deleted their account'),
        not_possible_now: error(
          'The project has no criteria yet, was over too long ago, or has a piece with this id and other content'
        ),
        too_large: error('The body is larger than 1 MB'),
        rate_limited: error(
          'Too many requests, or too many pieces in a day. Wait as many seconds as "retry-after" says'
        ),
      },
    },
  }
}
