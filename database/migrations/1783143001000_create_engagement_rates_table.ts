import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What an hour is worth, from a day until the next row begins. The first row
 * starts with the engagement.
 */
export default class extends BaseSchema {
  protected tableName = 'engagement_rates'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .integer('engagement_id')
        .unsigned()
        .notNullable()
        .references('engagements.id')
        .onDelete('CASCADE')
      table.date('starts_on').notNullable()
      // Hundredths of the engagement's currency, per hour.
      table.integer('rate').notNullable()
      table
        .integer('created_by_id')
        .unsigned()
        .nullable()
        .references('users.id')
        .onDelete('SET NULL')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['engagement_id', 'starts_on'])
      table.check('rate > 0', [], 'engagement_rates_rate_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
