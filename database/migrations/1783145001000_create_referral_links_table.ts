import { BaseSchema } from '@adonisjs/lucid/schema'

/** Somebody's personal link to an advert. One per person and advert. */
export default class extends BaseSchema {
  protected tableName = 'referral_links'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      // Random, and all that the address says about who made it.
      table.string('code', 32).notNullable().unique()
      table.integer('job_id').unsigned().notNullable().references('jobs.id').onDelete('CASCADE')
      table.integer('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['user_id', 'job_id'])
      table.index(['job_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
