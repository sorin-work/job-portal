import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * An applicant who was asked to answer these questions, one per application.
 * All of it goes when the candidate deletes their account.
 */
export default class extends BaseSchema {
  protected tableName = 'video_requests'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('application_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('applications.id')
        .onDelete('CASCADE')
      table
        .integer('invited_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      // As they were when the invitation went out: somebody may be preparing.
      table.text('introduction').nullable()
      table.jsonb('questions').notNullable()
      table.timestamp('expires_at', { useTz: true }).notNullable()

      // The explanation agreed to before the first recording. Written answers
      // need none.
      table.smallint('terms_version').nullable()
      table.timestamp('agreed_at', { useTz: true }).nullable()
      // How often sending a recording was started, for the limit.
      table.smallint('takes').notNullable().defaultTo(0)

      table.timestamp('sent_at', { useTz: true }).nullable()
      // What the candidate was promised when they sent it.
      table.timestamp('delete_videos_at', { useTz: true }).nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
