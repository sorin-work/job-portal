import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Labels of a company and who has one. A row is about an application or
 * about a contact from the talent pool who said yes, never about an account:
 * it ends with what it hangs on, and nobody else's label is found through the
 * person.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('company_labels', (table) => {
      table.increments('id')
      table
        .integer('company_id')
        .unsigned()
        .notNullable()
        .references('companies.id')
        .onDelete('CASCADE')
      table.string('name', 40).notNullable()
      // The name without case and stray spaces, so that "java " is "Java".
      table.string('key', 120).notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.unique(['company_id', 'key'])
    })

    this.schema.createTable('labelled_people', (table) => {
      table.increments('id')
      table
        .integer('label_id')
        .unsigned()
        .notNullable()
        .references('company_labels.id')
        .onDelete('CASCADE')
      table
        .integer('application_id')
        .unsigned()
        .nullable()
        .references('applications.id')
        .onDelete('CASCADE')
      table
        .integer('contact_request_id')
        .unsigned()
        .nullable()
        .references('contact_requests.id')
        .onDelete('CASCADE')
      table.integer('added_by_id').unsigned().nullable().references('users.id').onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
      table.unique(['label_id', 'application_id'])
      table.unique(['label_id', 'contact_request_id'])
      table.index(['application_id'])
      table.index(['contact_request_id'])
    })
    this.schema.raw(
      `ALTER TABLE labelled_people ADD CONSTRAINT labelled_people_one_check
       CHECK (num_nonnulls(application_id, contact_request_id) = 1)`
    )
  }

  async down() {
    this.schema.dropTable('labelled_people')
    this.schema.dropTable('company_labels')
  }
}
