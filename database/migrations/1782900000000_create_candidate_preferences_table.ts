import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * When, how much and for what pay a candidate wants to work. Apart from the
 * profile, because the minimum pay is private unless the candidate shares it
 * and a query for a profile should not bring it along by accident.
 */
export default class extends BaseSchema {
  protected tableName = 'candidate_preferences'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('user_id').unsigned().primary().references('users.id').onDelete('CASCADE')
      table.boolean('open_to_work').notNullable().defaultTo(false)
      table.date('available_from').nullable()
      table.smallint('hours_per_week').nullable()
      table.integer('min_pay').nullable()
      table.string('min_pay_currency', 3).nullable()
      table.string('min_pay_period', 8).nullable()
      table.boolean('share_min_pay').notNullable().defaultTo(false)
      table.jsonb('employment_types').notNullable().defaultTo('[]')
      table.jsonb('remote_policies').notNullable().defaultTo('[]')
      table.string('time_zone', 64).nullable()
      table.jsonb('work_permits').notNullable().defaultTo('[]')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
