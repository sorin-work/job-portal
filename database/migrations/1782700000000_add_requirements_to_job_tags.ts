import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('job_tags', (table) => {
      // Adverts from before this column never said that a tag is a must, so
      // theirs are not turned into one.
      table.boolean('required').notNullable().defaultTo(false)
      table.smallint('min_years').nullable()
      table.check('min_years between 1 and 20', undefined, 'job_tags_min_years_check')
    })
  }

  async down() {
    this.schema.alterTable('job_tags', (table) => {
      table.dropColumn('required')
      table.dropColumn('min_years')
    })
  }
}
