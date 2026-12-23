import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A project of a company with a number of places, the adverts that feed it,
 * and the people who were offered a place.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('projects', (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table
        .integer('created_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.string('title', 140).notNullable()
      table.text('description').notNullable()
      // For whom the house company looks, as on its adverts.
      table.string('client', 120).nullable()
      table.smallint('places').notNullable()
      // Calendar days, not moments. No end means open-ended.
      table.date('starts_on').notNullable()
      table.date('ends_on').nullable()
      // A list of {slug, name, required, minYears}, what an advert asks of
      // its tags. Not in the table of tags: nobody searches for projects.
      table.jsonb('skills').notNullable()
      // Goes up with every change of what somebody says yes to.
      table.integer('revision').notNullable().defaultTo(1)
      table.timestamp('closed_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index(['company_id', 'starts_on'])
      table.check('places between 1 and 500', undefined, 'projects_places_check')
      table.check('ends_on is null or ends_on >= starts_on', undefined, 'projects_dates_check')
    })

    this.schema.createTable('project_adverts', (table) => {
      table
        .integer('project_id')
        .unsigned()
        .notNullable()
        .references('projects.id')
        .onDelete('CASCADE')
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      table.primary(['project_id', 'job_id'])
      table.index(['job_id'])
    })

    this.schema.createTable('project_people', (table) => {
      table.increments('id')
      table
        .integer('project_id')
        .unsigned()
        .notNullable()
        .references('projects.id')
        .onDelete('CASCADE')
      table
        .integer('candidate_id')
        .unsigned()
        .notNullable()
        .references('users.id')
        .onDelete('CASCADE')
      // What the offer rests on: how the company knows this person.
      table
        .integer('application_id')
        .unsigned()
        .nullable()
        .references('applications.id')
        .onDelete('SET NULL')
      table
        .integer('contact_request_id')
        .unsigned()
        .nullable()
        .references('contact_requests.id')
        .onDelete('SET NULL')
      table.string('status', 16).notNullable()
      // When this person starts, if not with the project.
      table.date('starts_on').nullable()
      table.timestamp('expires_at', { useTz: true }).nullable()
      // How often they were offered a place, and how often they did not answer.
      table.smallint('offers').notNullable().defaultTo(0)
      table.smallint('unanswered').notNullable().defaultTo(0)
      // On the waiting list. Kept while a place is offered to them from there.
      table.integer('position').nullable()
      table
        .integer('offered_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.unique(['project_id', 'candidate_id'])
      table.index(['candidate_id'])
      table.index(['application_id'])
      table.index(['contact_request_id'])
      table.check(
        "status in ('offered', 'placed', 'waiting', 'declined', 'ended', 'left', 'removed')",
        undefined,
        'project_people_status_check'
      )
      table.check(
        "status <> 'offered' or expires_at is not null",
        undefined,
        'project_people_offer_check'
      )
      table.check(
        "case status when 'waiting' then position is not null when 'offered' then true else position is null end",
        undefined,
        'project_people_position_check'
      )
    })
    this.schema.raw(
      "CREATE INDEX project_people_offered_idx ON project_people (expires_at) WHERE status = 'offered'"
    )

    this.schema.createTable('project_events', (table) => {
      table.increments('id')
      table
        .integer('project_id')
        .unsigned()
        .notNullable()
        .references('projects.id')
        .onDelete('CASCADE')
      // What was written about somebody goes with them. Null from the start
      // for "somebody deleted their account".
      table
        .integer('person_id')
        .unsigned()
        .nullable()
        .references('project_people.id')
        .onDelete('CASCADE')
      table.integer('actor_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      table.string('kind', 16).notNullable()
      table.integer('from_position').nullable()
      table.integer('to_position').nullable()
      table.text('reason').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['project_id', 'id'])
      table.index(['person_id'])
    })
  }

  async down() {
    this.schema.dropTable('project_events')
    this.schema.dropTable('project_people')
    this.schema.dropTable('project_adverts')
    this.schema.dropTable('projects')
  }
}
