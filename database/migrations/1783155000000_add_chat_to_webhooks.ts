import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Webhooks that write into a channel of Slack or Microsoft Teams instead of
 * telling a program. They are delivered, tried again and switched off like the
 * others, so they are rows of the same table.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('webhooks', (table) => {
      // `program`, `slack` or `teams`. For the last two `url` has only the
      // server, and `secret` the whole address, encrypted.
      table.string('service', 8).notNullable().defaultTo('program')
      // Null: for all adverts that have no address of their own.
      table
        .integer('job_id')
        .unsigned()
        .nullable()
        .references('jobs.id')
        .onDelete('CASCADE')
        .unique()
      // The next message goes out after this, with all that has come up by then.
      table.timestamp('grouped_until', { useTz: true }).nullable()
    })
    this.schema.raw(
      `CREATE UNIQUE INDEX webhooks_one_chat_per_company ON webhooks (company_id)
       WHERE service <> 'program' AND job_id IS NULL`
    )
  }

  async down() {
    // Without the column they would be taken for addresses of programs.
    this.schema.raw("DELETE FROM webhooks WHERE service <> 'program'")
    this.schema.raw('DROP INDEX webhooks_one_chat_per_company')
    this.schema.alterTable('webhooks', (table) => {
      table.dropColumns('service', 'job_id', 'grouped_until')
    })
  }
}
