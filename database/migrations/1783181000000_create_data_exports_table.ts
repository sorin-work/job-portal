import { BaseSchema } from '@adonisjs/lucid/schema'

/** The one archive somebody has asked for with everything about them. */
export default class extends BaseSchema {
  protected tableName = 'data_exports'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('user_id')
        .notNullable()
        .unsigned()
        .unique()
        .references('users.id')
        .onDelete('CASCADE')
      table.string('status', 10).notNullable().defaultTo('waiting')
      table.string('file_key', 60).nullable().unique()
      table.bigInteger('size').nullable()
      table.timestamp('asked_at', { useTz: true }).notNullable()
      table.timestamp('ready_at', { useTz: true }).nullable()
      table.timestamp('expires_at', { useTz: true }).nullable().index()
    })
    this.schema.raw(
      `ALTER TABLE data_exports
         ADD CONSTRAINT data_exports_status_check
           CHECK (status IN ('waiting', 'ready', 'failed')),
         ADD CONSTRAINT data_exports_ready_check
           CHECK ((status = 'ready') = (file_key IS NOT NULL)
             AND num_nonnulls(file_key, size, ready_at, expires_at) IN (0, 4))`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
