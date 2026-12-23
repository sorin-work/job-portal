import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What the company promises to whoever brings the person it hires. No row
 * means no reward, which is how every advert starts.
 */
export default class extends BaseSchema {
  protected tableName = 'referral_offers'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('job_id').unsigned().primary().references('jobs.id').onDelete('CASCADE')
      table.integer('amount').notNullable()
      table.string('currency', 3).notNullable()
      table.smallint('stay_days').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
    this.schema.raw(
      'ALTER TABLE referral_offers ADD CONSTRAINT referral_offers_terms_check CHECK (amount > 0 AND stay_days > 0)'
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
