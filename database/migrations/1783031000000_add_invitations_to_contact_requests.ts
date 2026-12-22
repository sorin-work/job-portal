import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A contact request can also be an invitation to apply. A yes to one of
 * those leads to an application, which the request then points to.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('contact_requests', (table) => {
      table.string('kind', 16).notNullable().defaultTo('talk')
      table
        .integer('application_id')
        .unsigned()
        .nullable()
        .references('applications.id')
        .onDelete('SET NULL')
      table.index(['application_id'])
    })
    this.schema.raw(
      "ALTER TABLE contact_requests ADD CONSTRAINT contact_requests_kind_check CHECK (kind IN ('talk', 'apply', 'interview'))"
    )
    // The link tells the company who somebody from the pool is, so the
    // database holds it back until there is a yes as well.
    this.schema.raw(
      "ALTER TABLE contact_requests ADD CONSTRAINT contact_requests_application_check CHECK (application_id IS NULL OR (status = 'accepted' AND kind <> 'talk'))"
    )
  }

  async down() {
    this.schema.raw('ALTER TABLE contact_requests DROP CONSTRAINT contact_requests_kind_check')
    this.schema.raw(
      'ALTER TABLE contact_requests DROP CONSTRAINT contact_requests_application_check'
    )
    this.schema.alterTable('contact_requests', (table) => {
      table.dropColumn('application_id')
      table.dropColumn('kind')
    })
  }
}
